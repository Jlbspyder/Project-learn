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
