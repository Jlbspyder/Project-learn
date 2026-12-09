import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { createHash } from 'node:crypto'
import supertest from 'supertest'
import type { Express } from 'express'
import type { PrismaClient } from '@prisma/client'

const runFile = promisify(execFile)
let mongo: MongoMemoryReplSet, db: PrismaClient, app: Express, mediaRoot: string
type Account = {
  cookie: string
  agent: ReturnType<typeof supertest.agent>
  csrf: string
  id: string
}
let teacher: Account, stranger: Account, pupil: Account, outsider: Account
let classroomId: string
const lessons: {
  id: string
  assetId: string
  assignmentId: string
  versionId: string
}[] = []
const origin = 'http://localhost:5173'
function wav() {
  const bytes = Buffer.alloc(44 + 8000 * 2 * 20)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8000, 24)
  bytes.writeUInt32LE(16000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(bytes.length - 44, 40)
  return bytes
}
const audio = wav()
const mutate = (
  account: Account,
  method: 'post' | 'put' | 'patch' | 'delete',
  path: string,
  body?: object,
) =>
  account.agent[method](path)
    .set('Origin', origin)
    .set('X-CSRF-Token', account.csrf)
    .send(body)
const upload = (
  account: Account,
  lessonId: string,
  bytes: Buffer,
  mime = 'audio/wav',
  name = 'teacher.wav',
) =>
  account.agent
    .post(`/api/lessons/${lessonId}/assets`)
    .set('Origin', origin)
    .set('X-CSRF-Token', account.csrf)
    .set('Content-Type', mime)
    .set('X-File-Name', name)
    .set('X-Duration-Ms', '20000')
    .send(bytes)
async function account(email: string, role: string) {
  const agent = supertest.agent(app)
  const response = await agent
    .post('/api/auth/register')
    .set('Origin', origin)
    .send({
      email,
      role,
      password: 'Lesson-test-password!',
      displayName: email,
      demoAcknowledged: true,
    })
    .expect(201)
  return {
    agent,
    cookie: response.headers['set-cookie'][0].split(';')[0],
    csrf: response.body.csrfToken,
    id: response.body.user.id,
  }
}
beforeAll(async () => {
  mediaRoot = await mkdtemp(join(tmpdir(), 'learn-media-'))
  process.env.MEDIA_ROOT = mediaRoot
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('data/bin') },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  process.env.DATABASE_URL = mongo.getUri('lessons_test')
  process.env.APP_ORIGIN = origin
  process.env.ALLOW_DEMO_PUPIL_REGISTRATION = 'true'
  await runFile(
    process.execPath,
    [
      'node_modules/prisma/build/index.js',
      'db',
      'push',
      '--schema',
      'server/model/schema.prisma',
      '--skip-generate',
    ],
    { env: process.env, timeout: 60000 },
  )
  db = (await import('../model/db.js')).db
  app = (await import('../src/app.js')).createApp()
  teacher = await account('teacher@lesson.test', 'TEACHER')
  stranger = await account('stranger@lesson.test', 'TEACHER')
  pupil = await account('pupil@lesson.test', 'PUPIL')
  outsider = await account('outsider@lesson.test', 'PUPIL')
  classroomId = (
    await mutate(teacher, 'post', '/api/classrooms', {
      name: 'Lesson classroom',
      gradeBand: 'Demo',
    }).expect(201)
  ).body.id
  await db.enrollment.create({ data: { classroomId, pupilId: pupil.id } })
})
afterAll(async () => {
  await db?.$disconnect()
  await mongo?.stop()
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true })
})

describe('Phase 2 private lessons, original files and independent listening progress', () => {
  it('creates English and science drafts, uploads original audio and isolates drafts', async () => {
    for (const name of ['English', 'Science']) {
      const subjectId = (
        await mutate(teacher, 'post', '/api/subjects', { name }).expect(201)
      ).body.id
      const created = (
        await mutate(teacher, 'post', '/api/lessons', {
          subjectId,
          title: `${name} lesson`,
          gradeBand: 'Demo',
          notes: `${name} text alternative`,
          objectives: [`Learn ${name}`],
          manualQuestions: [
            { prompt: `Explain ${name}`, expectedAnswer: 'Private answer' },
          ],
        }).expect(201)
      ).body
      const uploaded = (await upload(teacher, created.id, audio).expect(201))
        .body
      lessons.push({
        id: created.id,
        assetId: uploaded.id,
        assignmentId: '',
        versionId: '',
      })
      expect(uploaded.storageKey).toBeUndefined()
      const stored = await db.asset.findUniqueOrThrow({
        where: { id: uploaded.id },
      })
      expect(await readFile(join(mediaRoot, stored.storageKey))).toEqual(audio)
      expect(stored.sha256).toBe(
        createHash('sha256').update(audio).digest('hex'),
      )
      for (const other of [stranger, pupil, outsider]) {
        await other.agent
          .get(`/api/lessons/${created.id}`)
          .expect(other === stranger ? 404 : 403)
        await other.agent.get(`/api/assets/${uploaded.id}/content`).expect(404)
        await upload(other, created.id, audio).expect(
          other === stranger ? 404 : 403,
        )
      }
    }
    expect((await teacher.agent.get('/api/lessons')).body).toHaveLength(2)
    await pupil.agent.get('/api/lessons').expect(403)
  })
  it('validates uploads, CSRF and ownership and accepts private text/PDF attachments', async () => {
    const lesson = lessons[0]
    await upload(
      teacher,
      lesson.id,
      Buffer.from('<script>bad</script>'),
    ).expect(400)
    await upload(teacher, lesson.id, audio, 'text/html').expect(400)
    await teacher.agent
      .post(`/api/lessons/${lesson.id}/assets`)
      .set('Origin', origin)
      .set('Content-Type', 'audio/wav')
      .send(audio.subarray(0, 44))
      .expect(403)
    await upload(teacher, lesson.id, audio.subarray(0, 44))
      .set('Origin', 'https://evil.invalid')
      .expect(403)
    await upload(teacher, lesson.id, audio)
      .set('X-Duration-Ms', '3600001')
      .expect(201)
      .then((response) => expect(response.body.durationMs).toBe(20000))
    process.env.MAX_UPLOAD_MB = '1'
    await upload(teacher, lesson.id, Buffer.alloc(1024 * 1024 + 1)).expect(413)
    delete process.env.MAX_UPLOAD_MB
    const text = (
      await upload(
        teacher,
        lesson.id,
        Buffer.from('Approved teacher notes <b>render as text</b>'),
        'text/plain',
        'notes.txt',
      ).expect(201)
    ).body
    expect(text.extractedText).toContain('Approved teacher notes')
    const pdf = (
      await upload(
        teacher,
        lesson.id,
        Buffer.from('%PDF-1.4\nsynthetic PDF fixture'),
        'application/pdf',
        'notes.pdf',
      ).expect(201)
    ).body
    expect(pdf.extractionStatus).toBe('TEACHER_TEXT_REQUIRED')
    expect(pdf.extractedText).toBeNull()
    await teacher.agent
      .get(`/api/assets/${pdf.id}/content`)
      .expect('Content-Disposition', /attachment/)
      .expect(200)
    await outsider.agent.get(`/api/assets/${pdf.id}/content`).expect(404)
    await teacher.agent
      .get(`/api/assets/${pdf.id}/content?view=1`)
      .expect(200)
      .expect('Content-Disposition', /inline/)
      .expect('X-Frame-Options', 'SAMEORIGIN')
    await outsider.agent.get(`/api/assets/${pdf.id}`).expect(404)
    for (const [name, mime] of [
      ['test01.doc', 'application/msword'],
      [
        'test01.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
    ]) {
      const bytes = await readFile(resolve('server/tests/fixtures', name))
      const word = (
        await upload(teacher, lesson.id, bytes, mime, name).expect(201)
      ).body
      expect(word.extractionStatus).toBe('EXTRACTED')
      await teacher.agent
        .get(`/api/assets/${word.id}/text`)
        .expect(200)
        .expect(/Unicode characters/)
      await outsider.agent.get(`/api/assets/${word.id}/text`).expect(404)
      const metadata = (
        await teacher.agent.get(`/api/assets/${word.id}`).expect(200)
      ).body
      expect(metadata.storageKey).toBeUndefined()
      expect(metadata.mimeType).toBe(mime)
    }
    await upload(
      teacher,
      lesson.id,
      Buffer.from('PK\x03\x04broken'),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'broken.docx',
    ).expect(400)
  })
  it('publishes snapshots, assigns both lessons and checks classroom/version ownership', async () => {
    for (const lesson of lessons) {
      const draft = (
        await teacher.agent.get(`/api/lessons/${lesson.id}`).expect(200)
      ).body
      await mutate(stranger, 'post', `/api/lessons/${lesson.id}/publish`, {
        revision: draft.revision,
      }).expect(404)
      lesson.versionId = (
        await mutate(teacher, 'post', `/api/lessons/${lesson.id}/publish`, {
          revision: draft.revision,
        }).expect(201)
      ).body.id
      await mutate(teacher, 'post', `/api/lessons/${lesson.id}/publish`, {
        revision: draft.revision,
      }).expect(409)
      await mutate(stranger, 'post', `/api/lessons/${lesson.id}/assign`, {
        classroomId,
        versionId: lesson.versionId,
      }).expect(404)
      lesson.assignmentId = (
        await mutate(teacher, 'post', `/api/lessons/${lesson.id}/assign`, {
          classroomId,
          versionId: lesson.versionId,
        }).expect(201)
      ).body.id
      await mutate(teacher, 'post', `/api/lessons/${lesson.id}/assign`, {
        classroomId,
        versionId: lesson.versionId,
      }).expect(409)
      const view = (
        await pupil.agent
          .get(`/api/assignments/${lesson.assignmentId}`)
          .expect(200)
      ).body
      expect(view.lessonVersion.manualQuestions).toEqual([
        { prompt: draft.manualQuestions[0].prompt },
      ])
      expect(view.lessonVersion.tutoringInstructions).toBeUndefined()
      expect(view.assets[0].storageKey).toBeUndefined()
      for (const material of view.assets.filter((a: { mimeType: string }) =>
        a.mimeType.includes('word'),
      )) {
        await pupil.agent.get(`/api/assets/${material.id}`).expect(200)
        await pupil.agent
          .get(`/api/assets/${material.id}/text`)
          .expect(200)
          .expect(/Unicode characters/)
      }
      await outsider.agent
        .get(`/api/assignments/${lesson.assignmentId}`)
        .expect(404)
      await outsider.agent
        .get(`/api/assets/${lesson.assetId}/content`)
        .expect(404)
      await stranger.agent
        .get(`/api/assets/${lesson.assetId}/content`)
        .expect(404)
    }
    expect((await pupil.agent.get('/api/assignments')).body).toHaveLength(2)
    expect((await outsider.agent.get('/api/assignments')).body).toEqual([])
    await mutate(teacher, 'post', `/api/lessons/${lessons[0].id}/assign`, {
      classroomId,
      versionId: lessons[1].versionId,
    }).expect(404)
  })
  it('streams ranges and HEAD for seeking, preserves snapshots after draft revisions', async () => {
    const lesson = lessons[0]
    await pupil.agent
      .get(`/api/assets/${lesson.assetId}/content`)
      .set('Range', 'bytes=0-43')
      .expect(206)
      .expect('Content-Range', `bytes 0-43/${audio.length}`)
      .expect('Content-Length', '44')
    await pupil.agent
      .head(`/api/assets/${lesson.assetId}/content`)
      .expect(200)
      .expect('Content-Length', String(audio.length))
    await pupil.agent
      .get(`/api/assets/${lesson.assetId}/content`)
      .set('Range', `bytes=${audio.length + 10}-`)
      .expect(416)
    const draft = (await teacher.agent.get(`/api/lessons/${lesson.id}`)).body
    const changed = {
      ...draft,
      title: 'Revised private draft',
      notes: 'New private notes',
    }
    await mutate(teacher, 'patch', `/api/lessons/${lesson.id}`, changed).expect(
      200,
    )
    await mutate(teacher, 'patch', `/api/lessons/${lesson.id}`, changed).expect(
      409,
    )
    await mutate(
      teacher,
      'delete',
      `/api/lessons/${lesson.id}/assets/${lesson.assetId}`,
    ).expect(204)
    const view = (
      await pupil.agent.get(`/api/assignments/${lesson.assignmentId}`)
    ).body
    expect(view.lessonVersion.title).toBe('English lesson')
    expect(view.lessonVersion.notes).toBe('English text alternative')
    expect(
      view.assets.some((a: { id: string }) => a.id === lesson.assetId),
    ).toBe(true)
    await pupil.agent.get(`/api/assets/${lesson.assetId}/content`).expect(200)
  })
  it('persists each recording position across server recreation and revokes media/progress after removal', async () => {
    for (const [index, lesson] of lessons.entries()) {
      await mutate(
        pupil,
        'put',
        `/api/assignments/${lesson.assignmentId}/progress`,
        { assetId: lesson.assetId, positionMs: (index + 1) * 5000 },
      ).expect(200)
      await mutate(
        outsider,
        'put',
        `/api/assignments/${lesson.assignmentId}/progress`,
        { assetId: lesson.assetId, positionMs: 9000 },
      ).expect(404)
      await mutate(
        pupil,
        'put',
        `/api/assignments/${lesson.assignmentId}/progress`,
        { assetId: lesson.assetId, positionMs: -1 },
      ).expect(400)
    }
    await mutate(
      pupil,
      'put',
      `/api/assignments/${lessons[0].assignmentId}/progress`,
      { assetId: lessons[1].assetId, positionMs: 1000 },
    ).expect(404)
    await mutate(
      pupil,
      'put',
      `/api/assignments/${lessons[0].assignmentId}/progress`,
      { assetId: lessons[0].assetId, positionMs: 30000 },
    ).expect(400)
    const restarted = (await import('../src/app.js')).createApp()
    app = restarted
    for (const [index, lesson] of lessons.entries()) {
      const view = (
        await supertest(restarted)
          .get(`/api/assignments/${lesson.assignmentId}`)
          .set('Cookie', pupil.cookie)
          .expect(200)
      ).body
      expect(view.progress[0].positionMs).toBe((index + 1) * 5000)
      expect(view.progress[0].completed).toBe(false)
    }
    await db.enrollment.updateMany({
      where: { classroomId, pupilId: pupil.id },
      data: { status: 'INACTIVE' },
    })
    await pupil.agent
      .get(`/api/assets/${lessons[0].assetId}/content`)
      .expect(404)
    await pupil.agent
      .get(`/api/assignments/${lessons[0].assignmentId}`)
      .expect(404)
    await mutate(
      pupil,
      'put',
      `/api/assignments/${lessons[0].assignmentId}/progress`,
      { assetId: lessons[0].assetId, positionMs: 2000 },
    ).expect(404)
  })
  it('removes owned lessons from the library without deleting published versions or authorized assignments', async () => {
    const lesson = lessons[0]
    const version = await db.lessonVersion.findUniqueOrThrow({
      where: { id: lesson.versionId },
    })
    await mutate(stranger, 'delete', `/api/lessons/${lesson.id}`).expect(404)
    await mutate(pupil, 'delete', `/api/lessons/${lesson.id}`).expect(403)
    await teacher.agent
      .delete(`/api/lessons/${lesson.id}`)
      .set('Origin', origin)
      .expect(403)
    await db.enrollment.updateMany({
      where: { classroomId, pupilId: pupil.id },
      data: { status: 'ACTIVE' },
    })
    await mutate(teacher, 'delete', `/api/lessons/${lesson.id}`).expect(204)
    const list = (await teacher.agent.get('/api/lessons').expect(200)).body as {
      id: string
    }[]
    expect(list.some((item) => item.id === lesson.id)).toBe(false)
    await teacher.agent.get(`/api/lessons/${lesson.id}`).expect(404)
    expect(
      await db.lessonVersion.findUnique({ where: { id: lesson.versionId } }),
    ).toEqual(version)
    await pupil.agent.get(`/api/assignments/${lesson.assignmentId}`).expect(200)
    await pupil.agent.get(`/api/assets/${lesson.assetId}/content`).expect(200)
  })
})
