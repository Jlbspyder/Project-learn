import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import supertest from 'supertest'
import type { Express } from 'express'
import type { PrismaClient } from '@prisma/client'

const runFile = promisify(execFile)
let mongo: MongoMemoryReplSet
let app: Express
let db: PrismaClient
type Account = {
  agent: ReturnType<typeof supertest.agent>
  csrf: string
  id: string
}
let teacher: Account, otherTeacher: Account, pupil: Account, otherPupil: Account
let classroomId: string, subjectId: string
const origin = 'http://localhost:5173'
const password = 'Synthetic-test-password!'
it('supports private guest workspaces, role switching and registration without losing work', async () => {
  const guest = supertest.agent(app)
  await guest.post('/api/auth/guest').send({}).expect(403)
  const started = await guest
    .post('/api/auth/guest')
    .set('Origin', origin)
    .send({ role: 'TEACHER' })
    .expect(201)
  expect(started.body.user.isGuest).toBe(true)
  const account = {
    agent: guest,
    csrf: started.body.csrfToken,
    id: started.body.user.id,
  }
  const subject = await mutate(account, 'post', '/api/subjects', {
    name: 'Guest science',
    description: '',
  }).expect(201)
  const stranger = supertest.agent(app)
  const other = await stranger
    .post('/api/auth/guest')
    .set('Origin', origin)
    .send({})
    .expect(201)
  expect(other.body.user.id).not.toBe(account.id)
  await stranger.get(`/api/subjects/${subject.body.id}`).expect(404)
  await guest
    .post('/api/auth/guest')
    .set('Origin', origin)
    .send({ role: 'PUPIL' })
    .expect(403)
  const switched = await mutate(account, 'post', '/api/auth/guest', {
    role: 'PUPIL',
  }).expect(200)
  expect(switched.body.user.id).toBe(account.id)
  expect(switched.body.user.role).toBe('PUPIL')
  const registered = await mutate(account, 'post', '/api/auth/register', {
    email: 'guest-upgraded@example.test',
    password,
    displayName: 'Explorer',
    role: 'TEACHER',
    demoAcknowledged: true,
  }).expect(201)
  expect(registered.body.user.id).toBe(account.id)
  expect(registered.body.user.isGuest).toBe(false)
  await guest.get(`/api/subjects/${subject.body.id}`).expect(200)
})
const mutate = (
  account: Account,
  method: 'post' | 'patch' | 'delete',
  url: string,
  data?: object,
) =>
  account.agent[method](url)
    .set('Origin', origin)
    .set('X-CSRF-Token', account.csrf)
    .send(data)

async function register(
  email: string,
  role: 'TEACHER' | 'PUPIL',
): Promise<Account> {
  const agent = supertest.agent(app)
  const response = await agent
    .post('/api/auth/register')
    .set('Origin', origin)
    .send({
      email,
      password,
      displayName: email.split('@')[0],
      role,
      demoAcknowledged: true,
    })
    .expect(201)
  return { agent, csrf: response.body.csrfToken, id: response.body.user.id }
}
async function invitation(usageLimit = 1) {
  return (
    await mutate(
      teacher,
      'post',
      `/api/classrooms/${classroomId}/invitations`,
      { expiresInHours: 24, usageLimit },
    ).expect(201)
  ).body as { id: string; code: string }
}

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('data/bin') },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  process.env.DATABASE_URL = mongo.getUri('foundation_test')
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
  teacher = await register('teacher@test.learn', 'TEACHER')
  otherTeacher = await register('other-teacher@test.learn', 'TEACHER')
  pupil = await register('pupil@test.learn', 'PUPIL')
  otherPupil = await register('other-pupil@test.learn', 'PUPIL')
})
afterAll(async () => {
  await db?.$disconnect()
  await mongo?.stop()
})

describe('Phase 1 authentication and authorization with real MongoDB', () => {
  it('accepts eight-character passwords for registration and login, and rejects seven', async () => {
    const data = {
      email: 'eight@test.learn',
      password: 'eight123',
      displayName: 'Synthetic test',
      role: 'TEACHER',
      demoAcknowledged: true,
    }
    await supertest(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({ ...data, password: 'seven12' })
      .expect(400)
    await supertest(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send(data)
      .expect(201)
    const duplicate = await supertest(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({ ...data, password: 'different123' })
      .expect(409)
    expect(duplicate.body.error.message).toContain(
      'Sign in with its existing password',
    )
    await supertest(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: data.email, password: 'different123' })
      .expect(401)
    await supertest(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: data.email, password: data.password })
      .expect(200)
  })
  it('hashes passwords and session tokens, protects cookies and hides credentials', async () => {
    const stored = await db.user.findUniqueOrThrow({
      where: { id: teacher.id },
    })
    expect(stored.passwordHash).not.toBe(password)
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$12\$/)
    const login = await supertest(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: stored.email, password })
      .expect(200)
    expect(login.body.user.passwordHash).toBeUndefined()
    const cookie = login.headers['set-cookie'][0]
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    const raw = cookie.split(';')[0].split('=')[1]
    expect(
      await db.session.findUnique({ where: { tokenHash: raw } }),
    ).toBeNull()
    await supertest(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: stored.email, password: 'Incorrect-password!' })
      .expect(401)
    await supertest(app).get('/api/dashboard').expect(401)
  })
  it('rejects missing CSRF, foreign origins, invalid input, duplicate accounts and unauthorized role changes', async () => {
    await teacher.agent
      .post('/api/subjects')
      .set('Origin', origin)
      .send({ name: 'No CSRF' })
      .expect(403)
    await teacher.agent
      .post('/api/subjects')
      .set('Origin', 'https://evil.invalid')
      .set('X-CSRF-Token', teacher.csrf)
      .send({ name: 'Bad origin' })
      .expect(403)
    await mutate(teacher, 'post', '/api/classrooms', {
      name: '',
      gradeBand: '10',
    }).expect(400)
    await teacher.agent.get('/api/classrooms/not-an-id').expect(400)
    await supertest(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({
        email: 'teacher@test.learn',
        password,
        displayName: 'Duplicate',
        role: 'TEACHER',
        demoAcknowledged: true,
      })
      .expect(409)
    await mutate(pupil, 'post', '/api/classrooms', {
      name: 'Forbidden',
      gradeBand: '10',
    }).expect(403)
    await mutate(pupil, 'post', '/api/subjects', { name: 'Forbidden' }).expect(
      403,
    )
    await mutate(pupil, 'patch', '/api/auth/me', { role: 'TEACHER' }).expect(
      404,
    )
  })
  it('creates two configurable subjects and a classroom, with persisted dashboard counts', async () => {
    const english = await mutate(teacher, 'post', '/api/subjects', {
      name: 'English',
      description: 'Fictional subject',
    }).expect(201)
    subjectId = english.body.id
    await mutate(teacher, 'post', '/api/subjects', {
      name: 'Custom science',
    }).expect(201)
    const classroom = await mutate(teacher, 'post', '/api/classrooms', {
      name: 'Synthetic classroom',
      gradeBand: '10–12',
    }).expect(201)
    classroomId = classroom.body.id
    const dashboard = await teacher.agent.get('/api/dashboard').expect(200)
    expect(dashboard.body).toMatchObject({
      classroomCount: 1,
      subjectCount: 2,
    })
    expect(
      (await teacher.agent.get('/api/subjects').expect(200)).body,
    ).toHaveLength(2)
    expect(await db.classroom.count({ where: { teacherId: teacher.id } })).toBe(
      1,
    )
    expect((await otherTeacher.agent.get('/api/dashboard')).body).toMatchObject(
      { classroomCount: 0, subjectCount: 0 },
    )
  })
  it('denies other teachers and pupils private resources even when IDs are known', async () => {
    for (const account of [otherTeacher, pupil, otherPupil]) {
      await account.agent.get(`/api/classrooms/${classroomId}`).expect(404)
      await account.agent
        .get(`/api/classrooms/${classroomId}/enrollments`)
        .expect(account === otherTeacher ? 404 : 403)
      await account.agent
        .get(`/api/classrooms/${classroomId}/invitations`)
        .expect(account === otherTeacher ? 404 : 403)
      await mutate(account, 'patch', `/api/classrooms/${classroomId}`, {
        name: 'Stolen',
        gradeBand: '10',
      }).expect(account === otherTeacher ? 404 : 403)
      await mutate(
        account,
        'post',
        `/api/classrooms/${classroomId}/invitations`,
        { expiresInHours: 1, usageLimit: 1 },
      ).expect(account === otherTeacher ? 404 : 403)
      await account.agent
        .get(`/api/subjects/${subjectId}`)
        .expect(account === otherTeacher ? 404 : 403)
      await mutate(account, 'patch', `/api/subjects/${subjectId}`, {
        name: 'Stolen',
      }).expect(account === otherTeacher ? 404 : 403)
    }
  })
  it('enrolls a pupil through a hashed invitation and exposes only their classroom', async () => {
    const invite = await invitation(2)
    expect(
      (await db.invitation.findUniqueOrThrow({ where: { id: invite.id } }))
        .codeHash,
    ).not.toBe(invite.code)
    await mutate(pupil, 'post', '/api/enrollments', {
      code: invite.code.toLowerCase(),
    }).expect(201)
    await mutate(pupil, 'post', '/api/enrollments', {
      code: invite.code,
    }).expect(409)
    expect(
      (await db.invitation.findUniqueOrThrow({ where: { id: invite.id } }))
        .uses,
    ).toBe(1)
    expect(
      (await pupil.agent.get('/api/classrooms')).body.map(
        (c: { id: string }) => c.id,
      ),
    ).toEqual([classroomId])
    expect((await pupil.agent.get('/api/dashboard')).body).toMatchObject({
      classroomCount: 1,
      subjectCount: null,
    })
    await pupil.agent.get(`/api/classrooms/${classroomId}`).expect(200)
    await otherPupil.agent.get(`/api/classrooms/${classroomId}`).expect(404)
    await pupil.agent
      .get(`/api/classrooms/${classroomId}/enrollments`)
      .expect(403)
    const members = (
      await teacher.agent.get(`/api/classrooms/${classroomId}/enrollments`)
    ).body
    expect(members).toHaveLength(1)
    expect(members[0].pupil).toEqual({ id: pupil.id, displayName: 'pupil' })
    const invitations = (
      await teacher.agent.get(`/api/classrooms/${classroomId}/invitations`)
    ).body
    expect(invitations[0].codeHash).toBeUndefined()
    expect(invitations[0].code).toBeUndefined()
  })
  it('rejects expired, revoked and exhausted invitations and prevents foreign revocation', async () => {
    const expired = await invitation()
    await db.invitation.update({
      where: { id: expired.id },
      data: { expiresAt: new Date(0) },
    })
    await mutate(otherPupil, 'post', '/api/enrollments', {
      code: expired.code,
    }).expect(400)
    const revoked = await invitation()
    await mutate(
      otherTeacher,
      'delete',
      `/api/classrooms/${classroomId}/invitations/${revoked.id}`,
    ).expect(404)
    await mutate(
      teacher,
      'delete',
      `/api/classrooms/${classroomId}/invitations/${revoked.id}`,
    ).expect(204)
    await mutate(otherPupil, 'post', '/api/enrollments', {
      code: revoked.code,
    }).expect(400)
    const exhausted = await invitation()
    await db.invitation.update({
      where: { id: exhausted.id },
      data: { uses: 1 },
    })
    await mutate(otherPupil, 'post', '/api/enrollments', {
      code: exhausted.code,
    }).expect(400)
    await mutate(teacher, 'post', '/api/enrollments', {
      code: exhausted.code,
    }).expect(403)
  })
  it('atomically allows only one concurrent redemption of a one-use code', async () => {
    const third = await register('third@test.learn', 'PUPIL')
    const fourth = await register('fourth@test.learn', 'PUPIL')
    const invite = await invitation()
    const results = await Promise.all([
      mutate(third, 'post', '/api/enrollments', { code: invite.code }),
      mutate(fourth, 'post', '/api/enrollments', { code: invite.code }),
    ])
    expect(results.filter((r) => r.status === 201)).toHaveLength(1)
    expect(results.filter((r) => [400, 409].includes(r.status))).toHaveLength(1)
    expect(
      (await db.invitation.findUniqueOrThrow({ where: { id: invite.id } }))
        .uses,
    ).toBe(1)
  })
  it('removes access immediately, permits re-enrollment only with a valid code, audits changes', async () => {
    await mutate(
      otherTeacher,
      'delete',
      `/api/classrooms/${classroomId}/enrollments/${pupil.id}`,
    ).expect(404)
    await mutate(
      pupil,
      'delete',
      `/api/classrooms/${classroomId}/enrollments/${pupil.id}`,
    ).expect(403)
    await mutate(
      teacher,
      'delete',
      `/api/classrooms/${classroomId}/enrollments/${pupil.id}`,
    ).expect(204)
    await pupil.agent.get(`/api/classrooms/${classroomId}`).expect(404)
    expect((await pupil.agent.get('/api/dashboard')).body.classroomCount).toBe(
      0,
    )
    const invite = await invitation()
    await mutate(pupil, 'post', '/api/enrollments', {
      code: invite.code,
    }).expect(201)
    expect(
      await db.enrollment.count({ where: { classroomId, pupilId: pupil.id } }),
    ).toBe(1)
    expect(
      await db.auditEvent.count({
        where: {
          action: 'ENROLLMENT_REMOVED',
          actorId: teacher.id,
          targetId: pupil.id,
        },
      }),
    ).toBe(1)
  })
  it('supports membership in multiple classrooms without exposing other pupils', async () => {
    const second = (
      await mutate(otherTeacher, 'post', '/api/classrooms', {
        name: 'Second classroom',
        gradeBand: '10–12',
      }).expect(201)
    ).body
    const invite = (
      await mutate(
        otherTeacher,
        'post',
        `/api/classrooms/${second.id}/invitations`,
        { expiresInHours: 1, usageLimit: 1 },
      ).expect(201)
    ).body
    await mutate(pupil, 'post', '/api/enrollments', {
      code: invite.code,
    }).expect(201)
    expect((await pupil.agent.get('/api/classrooms')).body).toHaveLength(2)
    await teacher.agent.get(`/api/classrooms/${second.id}`).expect(404)
    await pupil.agent
      .get(`/api/classrooms/${second.id}/enrollments`)
      .expect(403)
    expect((await otherPupil.agent.get('/api/classrooms')).body).toHaveLength(0)
    expect((await teacher.agent.get('/api/classrooms?page=2')).body).toEqual([])
    await teacher.agent.get('/api/classrooms?page=0').expect(400)
  })
  it('restores sessions after app restart, logs out, expires sessions and checks account status', async () => {
    const login = await supertest(app)
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'teacher@test.learn', password })
      .expect(200)
    const cookie = login.headers['set-cookie'][0].split(';')[0]
    const restarted = (await import('../src/app.js')).createApp()
    await supertest(restarted)
      .get('/api/auth/me')
      .set('Cookie', cookie)
      .expect(200)
    await supertest(restarted)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set('Origin', origin)
      .set('X-CSRF-Token', login.body.csrfToken)
      .expect(204)
    await supertest(app).get('/api/auth/me').set('Cookie', cookie).expect(401)
    await db.session.updateMany({
      where: { userId: otherPupil.id },
      data: { expiresAt: new Date(0) },
    })
    await otherPupil.agent.get('/api/dashboard').expect(401)
    await db.user.update({
      where: { id: otherTeacher.id },
      data: { status: 'INACTIVE' },
    })
    await otherTeacher.agent.get('/api/dashboard').expect(401)
  })
  it('seeds fictional accounts and four subjects idempotently without resetting passwords', async () => {
    const env = { ...process.env, DEMO_PASSWORD: password }
    const args = ['node_modules/tsx/dist/cli.mjs', 'server/src/seed.ts']
    await runFile(process.execPath, args, { env })
    const demo = await db.user.findUniqueOrThrow({
      where: { email: 'teacher@demo.learn' },
    })
    await runFile(process.execPath, args, {
      env: { ...env, DEMO_PASSWORD: 'Different-demo-password!' },
    })
    expect(
      (await db.user.findUniqueOrThrow({ where: { id: demo.id } }))
        .passwordHash,
    ).toBe(demo.passwordHash)
    expect(
      await db.user.count({ where: { email: { endsWith: '@demo.learn' } } }),
    ).toBe(4)
    expect(await db.subject.count({ where: { teacherId: demo.id } })).toBe(4)
    expect(await db.classroom.count({ where: { teacherId: demo.id } })).toBe(1)
  })
})
