import { beforeAll, afterAll, it, expect, vi } from 'vitest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import supertest from 'supertest'
import type { Express } from 'express'
import type { PrismaClient } from '@prisma/client'
import { workflowFixtureProvider } from './workflow-fixture.js'
import { randomUUID } from 'node:crypto'
import { createCanvas } from '@napi-rs/canvas'
import { readFile } from 'node:fs/promises'
let mongo: MongoMemoryReplSet, db: PrismaClient, app: Express, media: string
let processNextJob: typeof import('../intelligence/worker.js').processNextJob
type Account = {
  agent: ReturnType<typeof supertest.agent>
  csrf: string
  id: string
}
let teacher: Account, other: Account, pupil: Account, outsider: Account
const origin = 'http://localhost:5173'
const send = (
  account: Account,
  path: string,
  body = {},
  method: 'post' | 'patch' | 'put' = 'post',
) =>
  account.agent[method](`/api${path}`)
    .set('Origin', origin)
    .set('X-CSRF-Token', account.csrf)
    .send(body)
async function register(email: string, role: string): Promise<Account> {
  const agent = supertest.agent(app)
  const response = await agent
    .post('/api/auth/register')
    .set('Origin', origin)
    .send({
      email,
      role,
      displayName: 'Synthetic adult',
      password: 'Workflow-test-password',
      demoAcknowledged: true,
    })
    .expect(201)
  process.env.AI_TEST_USER_IDS = [
    process.env.AI_TEST_USER_IDS,
    response.body.user.id,
  ]
    .filter(Boolean)
    .join(',')
  return { agent, csrf: response.body.csrfToken, id: response.body.user.id }
}
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('data/bin') },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  process.env.DATABASE_URL = mongo.getUri('workflow_test')
  process.env.APP_ORIGIN = origin
  process.env.ALLOW_DEMO_PUPIL_REGISTRATION = 'true'
  media = await mkdtemp(`${tmpdir()}/learn-workflow-`)
  process.env.MEDIA_ROOT = media
  await promisify(execFile)(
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
  processNextJob = (await import('../intelligence/worker.js')).processNextJob
  teacher = await register('workflow-teacher@test.learn', 'TEACHER')
  other = await register('other@test.learn', 'TEACHER')
  pupil = await register('pupil@test.learn', 'PUPIL')
  outsider = await register('outsider@test.learn', 'PUPIL')
})
afterAll(async () => {
  await db?.$disconnect()
  await mongo?.stop()
  if (media) await rm(media, { recursive: true, force: true })
})
async function draft(title: string) {
  const classroom = (
    await send(teacher, '/classrooms', {
      name: title,
      gradeBand: 'Primary 2',
    }).expect(201)
  ).body
  const subject = (
    await send(teacher, '/subjects', { name: title }).expect(201)
  ).body
  const fields = {
    subjectId: subject.id,
    title,
    gradeBand: classroom.gradeBand,
    notes: 'A quarter is one of four equal parts.',
    workflowClassroomId: classroom.id,
  }
  const lesson = (await send(teacher, '/lessons', fields).expect(201)).body
  return { classroom, lesson, fields }
}
it('coordinates private preparation, reviewed generation, atomic publication, enrollment and reuse without duplicate paid jobs', async () => {
  const { classroom, lesson } = await draft('Sharing quarters')
  await send(teacher, `/classrooms/${classroom.id}/enrollments`, {
    email: 'pupil@test.learn',
  }).expect(201)
  await send(teacher, `/classrooms/${classroom.id}/enrollments`, {
    email: 'pupil@test.learn',
  }).expect(201)
  expect(
    await db.enrollment.count({ where: { classroomId: classroom.id } }),
  ).toBe(1)
  await send(other, `/classrooms/${classroom.id}/enrollments`, {
    email: 'outsider@test.learn',
  }).expect(404)
  await send(pupil, `/classrooms/${classroom.id}/enrollments`, {
    email: 'outsider@test.learn',
  }).expect(403)
  await send(teacher, `/classrooms/${classroom.id}/enrollments`, {
    email: 'workflow-teacher@test.learn',
  }).expect(404)
  await teacher.agent
    .post(`/api/lessons/${lesson.id}/workflow/prepare`)
    .set('Origin', origin)
    .send({ revision: lesson.revision })
    .expect(403)
  const prepared = (
    await send(teacher, `/lessons/${lesson.id}/workflow/prepare`, {
      revision: lesson.revision,
    }).expect(202)
  ).body
  expect(
    (await db.lesson.findUniqueOrThrow({ where: { id: lesson.id } })).status,
  ).toBe('DRAFT')
  await processNextJob(workflowFixtureProvider)
  const saved = (
    await teacher.agent.get(`/api/lessons/${lesson.id}`).expect(200)
  ).body
  const repeated = (
    await send(teacher, `/lessons/${lesson.id}/workflow/prepare`, {
      revision: saved.revision,
    }).expect(202)
  ).body
  expect(repeated.job.id).toBe(prepared.job.id)
  expect(await db.lessonVersion.count({ where: { lessonId: lesson.id } })).toBe(
    1,
  )
  expect(
    (await pupil.agent.get('/api/assignments').expect(200)).body,
  ).toHaveLength(0)
  let review = await db.lessonKnowledge.findFirstOrThrow({
    where: { lessonId: lesson.id },
  })
  const generation = {
    knowledgeId: review.id,
    revision: review.revision,
    reviewedSources: true,
  }
  await send(teacher, `/lessons/${lesson.id}/workflow/generate`, {
    ...generation,
    reviewedSources: false,
  }).expect(400)
  const job = (
    await send(
      teacher,
      `/lessons/${lesson.id}/workflow/generate`,
      generation,
    ).expect(202)
  ).body
  expect(
    (
      await send(
        teacher,
        `/lessons/${lesson.id}/workflow/generate`,
        generation,
      ).expect(200)
    ).body.id,
  ).toBe(job.id)
  const reason = vi.fn()
  await processNextJob({
    ...workflowFixtureProvider,
    reason: (schema, prompt, context, media) => {
      reason()
      return workflowFixtureProvider.reason(schema, prompt, context, media)
    },
  })
  expect(reason).toHaveBeenCalledTimes(1)
  review = await db.lessonKnowledge.findUniqueOrThrow({
    where: { id: review.id },
  })
  const publication = {
    knowledgeId: review.id,
    revision: review.revision,
    classroomId: classroom.id,
    reviewed: true,
  }
  await send(teacher, `/lessons/${lesson.id}/workflow/publish`, {
    ...publication,
    reviewed: false,
  }).expect(400)
  await send(
    other,
    `/lessons/${lesson.id}/workflow/publish`,
    publication,
  ).expect(404)
  await send(teacher, `/lessons/${lesson.id}/workflow/publish`, {
    ...publication,
    revision: 1,
  }).expect(409)
  expect(await db.assignment.count()).toBe(0)
  const publicationResults = await Promise.all([
    send(teacher, `/lessons/${lesson.id}/workflow/publish`, publication),
    send(teacher, `/lessons/${lesson.id}/workflow/publish`, publication),
  ])
  expect(publicationResults.map((result) => result.status).sort()).toEqual([
    200, 409,
  ])
  const assignment = publicationResults.find(
    (result) => result.status === 200,
  )!.body
  const approved = await db.lessonKnowledge.findUniqueOrThrow({
    where: { id: review.id },
  })
  expect(approved.status).toBe('APPROVED')
  expect(JSON.stringify(approved.content)).not.toContain('DRAFT')
  const visible = (await pupil.agent.get('/api/assignments').expect(200)).body
  expect(visible[0].id).toBe(assignment.id)
  expect(visible[0].learningState).toBe('NEW')
  expect(JSON.stringify(visible)).not.toContain('expectedAnswer')
  await outsider.agent.get(`/api/assignments/${assignment.id}`).expect(404)
  await pupil.agent.get(`/api/lessons/${lesson.id}/processing`).expect(403)
  const second = (
    await send(teacher, '/classrooms', {
      name: 'Second classroom',
      gradeBand: 'Primary 2',
    }).expect(201)
  ).body
  const reused = {
    ...publication,
    revision: approved.revision,
    classroomId: second.id,
    reuse: true,
  }
  const shared = (
    await send(
      teacher,
      `/lessons/${lesson.id}/workflow/publish`,
      reused,
    ).expect(200)
  ).body
  expect(
    (
      await send(
        teacher,
        `/lessons/${lesson.id}/workflow/publish`,
        reused,
      ).expect(200)
    ).body.id,
  ).toBe(shared.id)
  expect(await db.assignment.count()).toBe(2)
  expect(await db.processingJob.count({ where: { lessonId: lesson.id } })).toBe(
    2,
  )
  expect(reason).toHaveBeenCalledTimes(1)
  expect(
    (await pupil.agent.get('/api/assignments').expect(200)).body,
  ).toHaveLength(1)
  expect(
    await db.auditEvent.count({
      where: { action: 'KNOWLEDGE_APPROVED', targetId: review.id },
    }),
  ).toBe(1)
})
it('preserves completed sources after generation failure and rejects publishing changed or unreviewed materials', async () => {
  const { lesson, classroom, fields } = await draft('Interrupted draft')
  await send(teacher, `/lessons/${lesson.id}/workflow/prepare`, {
    revision: lesson.revision,
  }).expect(202)
  await processNextJob(workflowFixtureProvider)
  let review = await db.lessonKnowledge.findFirstOrThrow({
    where: { lessonId: lesson.id },
  })
  const sources = review.sources
  const job = (
    await send(teacher, `/lessons/${lesson.id}/workflow/generate`, {
      knowledgeId: review.id,
      revision: review.revision,
      reviewedSources: true,
    }).expect(202)
  ).body
  await processNextJob({
    ...workflowFixtureProvider,
    reason: async () => {
      throw new Error('Synthetic interruption')
    },
  })
  const failed = await db.processingJob.findUniqueOrThrow({
    where: { id: job.id },
  })
  expect(failed.status).toBe('FAILED')
  await teacher.agent.get(`/api/lessons/${lesson.id}/processing`).expect(200)
  expect(await processNextJob(workflowFixtureProvider)).toBe(false)
  await send(teacher, `/jobs/${job.id}/retry`).expect(202)
  await processNextJob(workflowFixtureProvider)
  review = await db.lessonKnowledge.findUniqueOrThrow({
    where: { id: review.id },
  })
  expect(JSON.stringify(review.sources)).toContain(
    'A quarter is one of four equal parts.',
  )
  expect(JSON.stringify(sources)).toContain(
    'A quarter is one of four equal parts.',
  )
  const saved = (
    await teacher.agent.get(`/api/lessons/${lesson.id}`).expect(200)
  ).body
  await send(
    teacher,
    `/lessons/${lesson.id}`,
    { ...fields, revision: saved.revision, notes: 'Changed teaching text.' },
    'patch',
  ).expect(200)
  await send(teacher, `/lessons/${lesson.id}/workflow/publish`, {
    knowledgeId: review.id,
    revision: review.revision,
    classroomId: classroom.id,
    reviewed: true,
  }).expect(409)
  expect(
    await db.assignment.count({ where: { classroomId: classroom.id } }),
  ).toBe(0)
  expect(
    (await db.lessonKnowledge.findUniqueOrThrow({ where: { id: review.id } }))
      .status,
  ).toBe('DRAFT')
})

it('saves a private library without classrooms, edits a profile, filters lessons and enforces syllabus ownership and compatibility', async () => {
  const owner = await register('library-owner@test.learn', 'TEACHER')
  const initial = (await owner.agent.get('/api/dashboard').expect(200)).body
  expect(initial).toMatchObject({
    classroomCount: 0,
    lessonCount: 0,
    pupilCount: 0,
  })
  await send(
    owner,
    '/profile',
    {
      displayName: 'Library teacher',
      designation: 'Primary teacher',
      teachingSubjects: 'Science',
    },
    'patch',
  ).expect(200)
  await send(
    pupil,
    '/profile',
    { displayName: 'Not a teacher' },
    'patch',
  ).expect(403)
  const subject = (
    await send(owner, '/subjects', { name: 'Basic Science' }).expect(201)
  ).body
  const fields = {
    subjectId: subject.id,
    title: 'Plant parts',
    gradeBand: 'Primary 3',
    notes: 'Plants have roots, stems and leaves.',
  }
  const lesson = (await send(owner, '/lessons', fields).expect(201)).body
  expect(lesson.status).toBe('DRAFT')
  expect(await db.processingJob.count({ where: { lessonId: lesson.id } })).toBe(
    0,
  )
  expect(await db.lessonVersion.count({ where: { lessonId: lesson.id } })).toBe(
    0,
  )
  await other.agent.get(`/api/lessons/${lesson.id}`).expect(404)
  const asset = (
    await owner.agent
      .post(`/api/lessons/${lesson.id}/assets`)
      .set('Origin', origin)
      .set('X-CSRF-Token', owner.csrf)
      .set('Content-Type', 'text/plain')
      .set('X-File-Name', 'plants.txt')
      .send(Buffer.from(fields.notes))
      .expect(201)
  ).body
  await other.agent.get(`/api/assets/${asset.id}/content`).expect(404)
  await outsider.agent.get(`/api/assets/${asset.id}/content`).expect(404)
  const list = (
    await owner.agent
      .get('/api/lessons?search=PLANT&grade=Primary%203')
      .expect(200)
  ).body
  expect(list.map((l: { id: string }) => l.id)).toEqual([lesson.id])
  expect(
    (await owner.agent.get('/api/lessons?grade=Primary%202')).body,
  ).toHaveLength(0)
  const syllabus = (
    await send(owner, '/syllabuses', {
      subjectId: subject.id,
      gradeBand: 'Primary 3',
    }).expect(201)
  ).body
  expect(
    (
      await send(owner, '/syllabuses', {
        subjectId: subject.id,
        gradeBand: 'Primary 3',
      }).expect(201)
    ).body.id,
  ).toBe(syllabus.id)
  await send(other, '/syllabuses', {
    subjectId: subject.id,
    gradeBand: 'Primary 3',
  }).expect(404)
  await pupil.agent.get('/api/syllabuses').expect(403)
  expect((await other.agent.get('/api/syllabuses')).body).toHaveLength(0)
  const planned = { id: randomUUID(), title: 'Living things', lessonIds: [] }
  const linked = {
    id: randomUUID(),
    title: 'Plant parts',
    lessonIds: [lesson.id],
  }
  const update = { revision: syllabus.revision, topics: [planned, linked] }
  await send(other, `/syllabuses/${syllabus.id}`, update, 'patch').expect(404)
  await owner.agent
    .patch(`/api/syllabuses/${syllabus.id}`)
    .set('Origin', origin)
    .send(update)
    .expect(403)
  let saved = (
    await send(owner, `/syllabuses/${syllabus.id}`, update, 'patch').expect(200)
  ).body
  await send(owner, `/syllabuses/${syllabus.id}`, update, 'patch').expect(409)
  saved = (
    await send(
      owner,
      `/syllabuses/${syllabus.id}`,
      {
        revision: saved.revision,
        topics: [linked, { ...planned, title: 'Living and non-living things' }],
      },
      'patch',
    ).expect(200)
  ).body
  expect((await owner.agent.get('/api/syllabuses')).body[0].topics[0].id).toBe(
    linked.id,
  )
  const wrongGrade = (
    await send(owner, '/lessons', { ...fields, gradeBand: 'Primary 2' }).expect(
      201,
    )
  ).body
  await send(
    owner,
    `/syllabuses/${syllabus.id}`,
    {
      revision: saved.revision,
      topics: [{ ...linked, lessonIds: [wrongGrade.id] }],
    },
    'patch',
  ).expect(400)
  const foreign = (
    await db.lesson.findFirstOrThrow({ where: { teacherId: teacher.id } })
  ).id
  await send(
    owner,
    `/syllabuses/${syllabus.id}`,
    { revision: saved.revision, topics: [{ ...linked, lessonIds: [foreign] }] },
    'patch',
  ).expect(400)
  await send(
    owner,
    `/syllabuses/${syllabus.id}`,
    { revision: saved.revision, topics: [planned] },
    'patch',
  ).expect(200)
  await owner.agent.get(`/api/lessons/${lesson.id}`).expect(200)
  const current = (await owner.agent.get(`/api/lessons/${lesson.id}`)).body
  await send(owner, `/lessons/${lesson.id}/workflow/prepare`, {
    revision: current.revision,
  }).expect(202)
  expect((await owner.agent.get(`/api/lessons/${lesson.id}`)).body.status).toBe(
    'DRAFT',
  )
  expect(
    await db.assignment.count({
      where: { lessonVersion: { lessonId: lesson.id } },
    }),
  ).toBe(0)
  await owner.agent
    .delete(`/api/syllabuses/${syllabus.id}`)
    .set('Origin', origin)
    .set('X-CSRF-Token', owner.csrf)
    .expect(204)
  await owner.agent.get(`/api/lessons/${lesson.id}`).expect(200)
  const profile = (await owner.agent.get('/api/dashboard')).body
  expect(profile).toMatchObject({
    classroomCount: 0,
    lessonCount: 2,
    pupilCount: 0,
    user: { displayName: 'Library teacher', designation: 'Primary teacher' },
  })
})

it('counts distinct pupils across classrooms and orders only authorized published assignments by syllabus', async () => {
  const owner = await register('ordering-owner@test.learn', 'TEACHER')
  const subject = (
    await send(owner, '/subjects', { name: 'Ordered science' }).expect(201)
  ).body
  const a = (
    await send(owner, '/classrooms', {
      name: 'Primary 3 A',
      gradeBand: 'Primary 3',
    })
  ).body
  const b = (
    await send(owner, '/classrooms', {
      name: 'Primary 3 B',
      gradeBand: 'Primary 3',
    })
  ).body
  for (const classroom of [a, b])
    await send(owner, `/classrooms/${classroom.id}/enrollments`, {
      email: 'outsider@test.learn',
    }).expect(201)
  const first = (
    await send(owner, '/lessons', {
      subjectId: subject.id,
      title: 'First topic',
      gradeBand: 'Primary 3',
      notes: 'First lesson',
    })
  ).body
  const second = (
    await send(owner, '/lessons', {
      subjectId: subject.id,
      title: 'Second topic',
      gradeBand: 'Primary 3',
      notes: 'Second lesson',
    })
  ).body
  for (const lesson of [first, second]) {
    const version = (
      await send(owner, `/lessons/${lesson.id}/publish`, {
        revision: lesson.revision,
      }).expect(201)
    ).body
    await send(owner, `/lessons/${lesson.id}/assign`, {
      versionId: version.id,
      classroomId: a.id,
    }).expect(201)
  }
  const syllabus = (
    await send(owner, '/syllabuses', {
      subjectId: subject.id,
      gradeBand: 'Primary 3',
    })
  ).body
  await send(
    owner,
    `/syllabuses/${syllabus.id}`,
    {
      revision: syllabus.revision,
      topics: [
        {
          id: randomUUID(),
          title: 'Private planned title',
          lessonIds: [first.id],
        },
        {
          id: randomUUID(),
          title: 'Private second title',
          lessonIds: [second.id],
        },
        { id: randomUUID(), title: 'Unpublished secret', lessonIds: [] },
      ],
    },
    'patch',
  ).expect(200)
  const assignments = (await outsider.agent.get('/api/assignments')).body
  expect(
    assignments.map(
      (entry: { lessonVersion: { lessonId: string } }) =>
        entry.lessonVersion.lessonId,
    ),
  ).toEqual([first.id, second.id])
  expect(assignments[0].classroom.teacher.displayName).toBe('Synthetic adult')
  expect(JSON.stringify(assignments)).not.toContain('Private planned title')
  expect(JSON.stringify(assignments)).not.toContain('Unpublished secret')
  expect((await owner.agent.get('/api/dashboard')).body).toMatchObject({
    classroomCount: 2,
    lessonCount: 2,
    pupilCount: 1,
  })
  await pupil.agent.get(`/api/assignments/${assignments[0].id}`).expect(404)
})

it('reports library totals beyond a page without counting archived lessons or another teacher', async () => {
  const owner = await register('large-library@test.learn', 'TEACHER')
  const subject = (
    await send(owner, '/subjects', { name: 'Library subject' }).expect(201)
  ).body
  await db.lesson.createMany({
    data: Array.from({ length: 52 }, (_, index) => ({
      teacherId: owner.id,
      subjectId: subject.id,
      title: `Synthetic lesson ${index + 1}`,
      gradeBand: 'Primary 1',
      objectives: [],
      draftAssetIds: [],
      ...(index === 51 ? { status: 'ARCHIVED' as const } : {}),
    })),
  })
  expect((await owner.agent.get('/api/lessons')).body).toHaveLength(50)
  expect((await owner.agent.get('/api/lessons?page=2')).body).toHaveLength(1)
  expect((await owner.agent.get('/api/dashboard')).body.lessonCount).toBe(51)
  const classroom = (
    await send(owner, '/classrooms', {
      name: 'Different grade',
      gradeBand: 'Primary 2',
    }).expect(201)
  ).body
  const lesson = (
    await send(owner, '/lessons', {
      subjectId: subject.id,
      title: 'Primary one only',
      gradeBand: 'Primary 1',
      notes: 'Synthetic source.',
    }).expect(201)
  ).body
  const version = (
    await send(owner, `/lessons/${lesson.id}/publish`, {
      revision: lesson.revision,
    }).expect(201)
  ).body
  await send(owner, `/lessons/${lesson.id}/assign`, {
    classroomId: classroom.id,
    versionId: version.id,
  }).expect(400)
  const prepared = (
    await send(owner, `/lessons/${lesson.id}/workflow/prepare`, {
      revision: lesson.revision + 1,
    }).expect(202)
  ).body
  // The version exists, but a classroom of a different known primary grade is ineligible.
  const review = await db.lessonKnowledge.create({
    data: {
      lessonId: lesson.id,
      lessonVersionId: prepared.versionId,
      ownerId: owner.id,
      sources: [],
      content: {},
      sequence: 1,
      instructions: 'synthetic-grade-check',
    },
  })
  await send(owner, `/lessons/${lesson.id}/workflow/publish`, {
    knowledgeId: review.id,
    revision: review.revision,
    classroomId: classroom.id,
    reviewed: true,
  }).expect(400)
})

function portrait(color: string) {
  const canvas = createCanvas(64, 64),
    context = canvas.getContext('2d')
  context.fillStyle = color
  context.fillRect(0, 0, 64, 64)
  return canvas.encode('png')
}
const photoUpload = (account: Account, bytes: Buffer) =>
  account.agent
    .post('/api/profile/avatar/photo')
    .set('Origin', origin)
    .set('X-CSRF-Token', account.csrf)
    .set('X-Photo-Consent', 'true')
    .set('Content-Type', 'image/png')
    .send(bytes)

it('keeps photos private, requires explicit caricature approval, reuses requests and removes originals and generated files', async () => {
  const source = await portrait('#bd9874'),
    generated = await portrait('#a46ba0')
  const generator = vi.fn(async () => generated)
  app = (await import('../src/app.js')).createApp({
    avatarGenerator: generator,
  })
  const owner = await register('avatar-owner@test.learn', 'TEACHER')
  const photo = (await photoUpload(owner, source).expect(200)).body
  expect(photo.kind).toBe('PHOTO')
  expect(JSON.stringify(photo)).not.toMatch(
    /avatarPhotoKey|avatarPreviewKey|storageKey/,
  )
  expect(
    (await owner.agent.get('/api/profile/avatar')).body.generationAvailable,
  ).toBe(true)
  await other.agent.get(`/api/teachers/${owner.id}/avatar`).expect(404)
  await outsider.agent.get(`/api/teachers/${owner.id}/avatar`).expect(404)
  await pupil.agent.get('/api/profile/avatar/photo').expect(403)
  await owner.agent
    .post('/api/profile/avatar/photo')
    .set('Origin', origin)
    .set('Content-Type', 'image/png')
    .set('X-Photo-Consent', 'true')
    .send(source)
    .expect(403)
  await photoUpload(owner, Buffer.from('not a photo')).expect(400)
  await send(owner, '/profile/avatar/generate', {
    requestId: 'invalid',
  }).expect(400)
  expect(generator).not.toHaveBeenCalled()
  const requestId = randomUUID()
  const preview = (
    await send(owner, '/profile/avatar/generate', {
      requestId,
      consent: true,
    }).expect(200)
  ).body
  expect(preview.kind).toBe('PHOTO')
  expect(preview.previewUrl).toBeTruthy()
  await owner.agent.get('/api/profile/avatar/preview').expect(200)
  await other.agent.get('/api/profile/avatar/preview').expect(404)
  await send(owner, '/profile/avatar/generate', {
    requestId,
    consent: true,
  }).expect(200)
  expect(generator).toHaveBeenCalledTimes(1)
  const approved = (
    await send(
      owner,
      '/profile/avatar',
      { kind: 'PREVIEW', revision: preview.user.avatarRevision },
      'patch',
    ).expect(200)
  ).body
  expect(approved.kind).toBe('CARICATURE')
  expect(approved.previewUrl).toBeNull()
  expect(approved.user.avatarUrl).toMatch(/\/api\/teachers\/.*\/avatar\?v=/)
  await send(
    owner,
    '/profile/avatar',
    { kind: 'PHOTO', revision: preview.user.avatarRevision },
    'patch',
  ).expect(409)
  const classroom = (
    await send(owner, '/classrooms', {
      name: 'Avatar class',
      gradeBand: 'Primary 2',
    })
  ).body
  await send(owner, `/classrooms/${classroom.id}/enrollments`, {
    email: 'outsider@test.learn',
  }).expect(201)
  await outsider.agent.get(`/api/teachers/${owner.id}/avatar`).expect(200)
  const stored = await db.user.findUniqueOrThrow({ where: { id: owner.id } })
  expect(
    (await outsider.agent.get(`/api/teachers/${owner.id}/avatar`)).body,
  ).toEqual(await readFile(resolve(media, stored.avatarCaricatureKey!)))
  const defaultState = (
    await send(
      owner,
      '/profile/avatar',
      { kind: 'DEFAULT', revision: approved.user.avatarRevision },
      'patch',
    )
  ).body
  expect(defaultState.user.avatarUrl).toBeNull()
  await outsider.agent.get(`/api/teachers/${owner.id}/avatar`).expect(404)
  await send(
    owner,
    '/profile/avatar',
    { kind: 'PHOTO', revision: defaultState.user.avatarRevision },
    'patch',
  ).expect(200)
  await outsider.agent.get(`/api/teachers/${owner.id}/avatar`).expect(200)
  await db.enrollment.updateMany({
    where: { classroomId: classroom.id },
    data: { status: 'INACTIVE' },
  })
  await outsider.agent.get(`/api/teachers/${owner.id}/avatar`).expect(404)
  const guest = supertest.agent(app)
  const guestSession = (
    await guest
      .post('/api/auth/guest')
      .set('Origin', origin)
      .send({ role: 'TEACHER' })
      .expect(201)
  ).body
  await photoUpload(
    { agent: guest, id: guestSession.user.id, csrf: guestSession.csrfToken },
    source,
  ).expect(200)
  process.env.AI_TEST_USER_IDS += `,${guestSession.user.id}`
  await send(
    { agent: guest, id: guestSession.user.id, csrf: guestSession.csrfToken },
    '/profile/avatar/generate',
    { requestId: randomUUID(), consent: true },
  ).expect(200)
  expect(generator).toHaveBeenCalledTimes(2)
  await owner.agent
    .delete('/api/profile/avatar')
    .set('Origin', origin)
    .set('X-CSRF-Token', owner.csrf)
    .expect(200)
  await expect(
    readFile(resolve(media, stored.avatarPhotoKey!)),
  ).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(
    readFile(resolve(media, stored.avatarCaricatureKey!)),
  ).rejects.toMatchObject({ code: 'ENOENT' })
  expect(
    (await owner.agent.get('/api/profile/avatar')).body.photoUrl,
  ).toBeNull()
})

it('does not restore a photo or preview replaced while generation is running', async () => {
  let finish!: (bytes: Buffer) => void, entered!: () => void
  const ready = new Promise<void>((resolve) => {
    entered = resolve
  })
  const result = new Promise<Buffer>((resolve) => {
    finish = resolve
  })
  const generator = vi.fn(async () => {
    entered()
    return result
  })
  app = (await import('../src/app.js')).createApp({
    avatarGenerator: generator,
  })
  const owner = await register('avatar-race@test.learn', 'TEACHER')
  await photoUpload(owner, await portrait('#b88164')).expect(200)
  const requestId = randomUUID()
  const running = send(owner, '/profile/avatar/generate', {
    requestId,
    consent: true,
  }).then((response) => response)
  await ready
  await send(owner, '/profile/avatar/generate', {
    requestId,
    consent: true,
  }).expect(409)
  const replacement = (
    await photoUpload(owner, await portrait('#7498ac')).expect(200)
  ).body
  finish(await portrait('#e7adbf'))
  expect((await running).status).toBe(409)
  const latest = (await owner.agent.get('/api/profile/avatar')).body
  expect(latest.photoUrl).toBe(replacement.photoUrl)
  expect(latest.previewUrl).toBeNull()
  expect(generator).toHaveBeenCalledTimes(1)
})

it('replaces a saved photo on an older profile whose revision field is missing', async () => {
  const owner = await register('legacy-avatar@test.learn', 'TEACHER')
  await photoUpload(owner, await portrait('#bd9874')).expect(200)
  const original = await db.user.findUniqueOrThrow({ where: { id: owner.id } })
  await db.$runCommandRaw({
    update: 'User',
    updates: [
      { q: { _id: { $oid: owner.id } }, u: { $unset: { avatarRevision: '' } } },
    ],
  })
  const legacy = await db.user.findUniqueOrThrow({ where: { id: owner.id } })
  expect(legacy.avatarRevision).toBe(0)
  const replaced = (
    await photoUpload(owner, await portrait('#7498ac')).expect(200)
  ).body
  expect(replaced.user.avatarRevision).toBe(1)
  const saved = await db.user.findUniqueOrThrow({ where: { id: owner.id } })
  expect(saved.avatarPhotoKey).not.toBe(original.avatarPhotoKey)
  await expect(
    readFile(resolve(media, original.avatarPhotoKey!)),
  ).rejects.toThrow()
  const again = (
    await photoUpload(owner, await portrait('#e7adbf')).expect(200)
  ).body
  expect(again.user.avatarRevision).toBe(2)
})
it('publishes reviewed source material without a second AI generation', async () => {
  const { classroom, lesson } = await draft('Reviewed sources only')
  await send(teacher, `/lessons/${lesson.id}/workflow/prepare`, {
    revision: lesson.revision,
    writtenOnly: true,
  }).expect(202)
  let review = await db.lessonKnowledge.findFirstOrThrow({
    where: { lessonId: lesson.id },
  })
  // Preparation alone must not count as teacher review.
  const sources = (
    await import('../intelligence/contracts.js')
  ).sourcesSchema.parse(review.sources)
  await db.lessonKnowledge.update({
    where: { id: review.id },
    data: { sources: sources.map((s) => ({ ...s, reviewed: false })) },
  })
  const publication = () => ({
    knowledgeId: review.id,
    revision: review.revision,
    classroomId: classroom.id,
    reviewed: true,
    acknowledgeWarnings: true,
  })
  await send(
    teacher,
    `/lessons/${lesson.id}/workflow/publish`,
    publication(),
  ).expect(400)
  for (const [sourceIndex, source] of sources.entries()) {
    await send(
      teacher,
      `/knowledge/${review.id}/sources`,
      {
        revision: review.revision,
        sourceIndex,
        segments: source.segments.map((segment) => ({
          id: segment.id,
          text: segment.correctedText ?? segment.originalText,
        })),
      },
      'put',
    ).expect(200)
    review = await db.lessonKnowledge.findUniqueOrThrow({
      where: { id: review.id },
    })
  }
  expect(review.content).toMatchObject({ summary: [], questions: [] })
  const jobs = await db.processingJob.count({ where: { lessonId: lesson.id } })
  await send(
    teacher,
    `/lessons/${lesson.id}/workflow/publish`,
    publication(),
  ).expect(200)
  expect(
    (await db.lessonKnowledge.findUniqueOrThrow({ where: { id: review.id } }))
      .status,
  ).toBe('APPROVED')
  expect(await db.processingJob.count({ where: { lessonId: lesson.id } })).toBe(
    jobs,
  )
  expect(
    await db.assignment.count({
      where: {
        classroomId: classroom.id,
        lessonVersionId: review.lessonVersionId,
      },
    }),
  ).toBe(1)
})
it('publishes a text-only lesson without live AI access, recordings, questions or processing jobs', async () => {
  const { classroom, lesson } = await draft('Text without AI')
  const approved = process.env.AI_TEST_USER_IDS
  process.env.AI_TEST_USER_IDS = ''
  try {
    const result = (
      await send(teacher, `/lessons/${lesson.id}/workflow/prepare`, {
        revision: lesson.revision,
        writtenOnly: true,
      }).expect(202)
    ).body
    const review = await db.lessonKnowledge.findUniqueOrThrow({
      where: { id: result.knowledgeId },
    })
    expect(review.content).toMatchObject({
      summary: [{ text: lesson.notes }],
      questions: [],
    })
    expect(
      await db.processingJob.count({ where: { lessonId: lesson.id } }),
    ).toBe(0)
    await send(teacher, `/lessons/${lesson.id}/workflow/publish`, {
      knowledgeId: review.id,
      revision: review.revision,
      classroomId: classroom.id,
      reviewed: true,
    }).expect(200)
    expect(
      (await db.lesson.findUniqueOrThrow({ where: { id: lesson.id } })).status,
    ).toBe('PUBLISHED')
  } finally {
    process.env.AI_TEST_USER_IDS = approved
  }
})
