import { beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import supertest from 'supertest'
import { z } from 'zod'
import type { Express } from 'express'
import type { PrismaClient } from '@prisma/client'

let mongo: MongoMemoryReplSet, db: PrismaClient, app: Express
let provider: typeof import('../intelligence/provider.js').openAIProvider
const origin = 'http://localhost:5173'
type Account = {
  agent: ReturnType<typeof supertest.agent>
  id: string
  csrf: string
}
let approved: Account, ordinary: Account, guest: Account
async function register(name: string) {
  const agent = supertest.agent(app)
  const response = await agent
    .post('/api/auth/register')
    .set('Origin', origin)
    .send({
      email: `${name}@synthetic.test`,
      password: 'Synthetic-password!',
      displayName: name,
      role: 'TEACHER',
      demoAcknowledged: true,
      liveAIAllowed: true,
    })
    .expect(201)
  return { agent, id: response.body.user.id, csrf: response.body.csrfToken }
}
const schema = z.object({ ok: z.boolean() })
const payload = {
  status: 'completed',
  output: [{ content: [{ type: 'output_text', text: '{"ok":true}' }] }],
  usage: { input_tokens: 100, output_tokens: 10 },
}
const call = () =>
  provider.reason(schema, 'Original synthetic test lesson', {
    ownerId: approved.id,
    jobId: approved.id,
  })
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('data/bin') },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  process.env.DATABASE_URL = mongo.getUri('ai_controls')
  process.env.APP_ORIGIN = origin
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
  provider = (await import('../intelligence/provider.js')).openAIProvider
  approved = await register('approved')
  ordinary = await register('ordinary')
  const agent = supertest.agent(app)
  const response = await agent
    .post('/api/auth/guest')
    .set('Origin', origin)
    .send({ role: 'TEACHER' })
    .expect(201)
  guest = { agent, id: response.body.user.id, csrf: response.body.csrfToken }
})
beforeEach(async () => {
  vi.unstubAllGlobals()
  await db.aIUsage.deleteMany()
  await db.aIBudget.deleteMany()
  Object.assign(process.env, {
    AI_ENABLED: 'true',
    OPENAI_API_KEY: 'synthetic-never-real',
    AI_TEST_USER_IDS: approved.id,
    AI_MAX_CALL_USD: '0.1',
    AI_DAILY_BUDGET_USD: '0.2',
    AI_MONTHLY_BUDGET_USD: '1',
    AI_MAX_OUTPUT_TOKENS: '1000',
    AI_USER_DAILY_REQUEST_LIMIT: '100',
    AI_USER_MINUTE_REQUEST_LIMIT: '100',
    AI_USER_CONCURRENT_CALL_LIMIT: '1',
    AI_INPUT_USD_PER_MILLION: '8',
    AI_OUTPUT_USD_PER_MILLION: '40',
  })
})
afterAll(async () => {
  vi.unstubAllGlobals()
  await db?.$disconnect()
  await mongo?.stop()
})

it('allows live AI in a guest workspace without registration and preserves usage limits', async () => {
  const http = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(payload))),
    )
  vi.stubGlobal('fetch', http)
  process.env.AI_USER_DAILY_REQUEST_LIMIT = '1'
  expect((await guest.agent.get('/api/ai/access')).body.allowed).toBe(true)
  const context = { ownerId: guest.id, jobId: guest.id }
  await expect(
    provider.reason(schema, 'Synthetic guest lesson', context),
  ).resolves.toMatchObject({ ok: true })
  await expect(
    provider.reason(schema, 'Another guest lesson', context),
  ).rejects.toMatchObject({ status: 429 })
  expect(http).toHaveBeenCalledOnce()
  expect(await db.aIUsage.count()).toBe(1)
})
it('blocks inactive guests and unauthenticated paid requests', async () => {
  const http = vi.fn()
  vi.stubGlobal('fetch', http)
  await supertest(app)
    .post('/api/profile/avatar/generate')
    .set('Origin', origin)
    .send({})
    .expect(401)
  await db.user.update({
    where: { id: guest.id },
    data: { status: 'INACTIVE' },
  })
  try {
    await expect(
      provider.reason(schema, 'Synthetic', {
        ownerId: guest.id,
        jobId: guest.id,
      }),
    ).rejects.toMatchObject({ status: 403 })
    expect(http).not.toHaveBeenCalled()
  } finally {
    await db.user.update({
      where: { id: guest.id },
      data: { status: 'ACTIVE' },
    })
  }
})
it('keeps all real provider operations paused with AI disabled', async () => {
  process.env.AI_ENABLED = 'false'
  const http = vi.fn()
  vi.stubGlobal('fetch', http)
  await expect(call()).rejects.toThrow(/disabled/)
  await expect(
    provider.transcribe(Buffer.from('synthetic'), 1000, {
      ownerId: ordinary.id,
      jobId: ordinary.id,
    }),
  ).rejects.toThrow(/disabled/)
  const { generateAvatar } = await import('../intelligence/avatar.js')
  await expect(
    generateAvatar(ordinary.id, '0'.repeat(48)),
  ).rejects.toMatchObject({ status: 503 })
  expect(http).not.toHaveBeenCalled()
  expect(await db.aIUsage.count()).toBe(0)
})
it('allows registered accounts to use live AI without being allowlisted', async () => {
  const http = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload)))
  vi.stubGlobal('fetch', http)
  expect((await ordinary.agent.get('/api/ai/access')).body.allowed).toBe(true)
  await expect(
    provider.reason(schema, 'synthetic', {
      ownerId: ordinary.id,
      jobId: ordinary.id,
    }),
  ).resolves.toMatchObject({ ok: true })
  expect(http).toHaveBeenCalledOnce()
})
it('rejects a legacy $2 reservation against a reduced deployment budget without calling the provider', async () => {
  process.env.AI_MAX_CALL_USD = '2'
  const http = vi.fn()
  vi.stubGlobal('fetch', http)
  await expect(call()).rejects.toMatchObject({ status: 503 })
  expect(http).not.toHaveBeenCalled()
  expect(await db.aIBudget.count()).toBe(0)
})
it('atomically reserves reduced daily and monthly budgets, then settles both to the same known estimate', async () => {
  const http = vi.fn(async () => {
    const rows = await db.aIBudget.findMany({
      where: {
        day: {
          in: [
            new Date().toISOString().slice(0, 10),
            `month:${new Date().toISOString().slice(0, 7)}`,
          ],
        },
      },
    })
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => Math.abs(row.reservedUsd - 0.1) < 1e-9)).toBe(
      true,
    )
    return new Response(JSON.stringify(payload))
  })
  vi.stubGlobal('fetch', http)
  expect(await call()).toEqual({ ok: true })
  const usage = await db.aIUsage.findFirstOrThrow()
  expect(usage.reservedUsd).toBe(0.1)
  const budgets = await db.aIBudget.findMany({
    where: { day: { startsWith: 'user:' } },
  })
  expect(budgets[0].requests).toBe(1)
  const day = await db.aIBudget.findUniqueOrThrow({
    where: { day: new Date().toISOString().slice(0, 10) },
  })
  const month = await db.aIBudget.findUniqueOrThrow({
    where: { day: `month:${new Date().toISOString().slice(0, 7)}` },
  })
  expect(day.reservedUsd).toBeCloseTo(0.0012)
  expect(month.reservedUsd).toBeCloseTo(day.reservedUsd)
  expect(http).toHaveBeenCalledTimes(1)
})
it('retains unknown charges and never retries; the daily allowance blocks the next request', async () => {
  const http = vi
    .fn()
    .mockRejectedValue(new DOMException('Timeout', 'TimeoutError'))
  vi.stubGlobal('fetch', http)
  await expect(call()).rejects.toThrow('timed out')
  await expect(call()).rejects.toThrow('timed out')
  await expect(call()).rejects.toMatchObject({ status: 429 })
  expect(http).toHaveBeenCalledTimes(2)
  expect(
    await db.aIUsage.count({ where: { status: 'FAILED_OR_UNKNOWN' } }),
  ).toBe(2)
})
it('applies the global monthly allowance across users and does not consume counters for a blocked reservation', async () => {
  process.env.AI_MONTHLY_BUDGET_USD = '0.1'
  process.env.AI_TEST_USER_IDS += `,${ordinary.id}`
  const http = vi.fn().mockRejectedValue(new Error('Unknown provider outcome'))
  vi.stubGlobal('fetch', http)
  await expect(call()).rejects.toThrow('Unknown provider outcome')
  await expect(
    provider.reason(schema, 'synthetic', {
      ownerId: ordinary.id,
      jobId: ordinary.id,
    }),
  ).rejects.toThrow('Monthly')
  expect(http).toHaveBeenCalledTimes(1)
  expect(
    await db.aIBudget.findUnique({
      where: {
        day: `user:${ordinary.id}:${new Date().toISOString().slice(0, 10)}`,
      },
    }),
  ).toBeNull()
})
it('enforces persistent per-user daily and minute request limits independently of cheap successful calls', async () => {
  const http = vi.fn(async () => new Response(JSON.stringify(payload)))
  vi.stubGlobal('fetch', http)
  process.env.AI_USER_DAILY_REQUEST_LIMIT = '1'
  await call()
  await expect(call()).rejects.toThrow('allowance for today')
  process.env.AI_USER_DAILY_REQUEST_LIMIT = '100'
  process.env.AI_USER_MINUTE_REQUEST_LIMIT = '1'
  await expect(call()).rejects.toThrow('wait a minute')
  expect(http).toHaveBeenCalledTimes(1)
})
it('blocks parallel provider calls and rolls back every losing reservation', async () => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const http = vi.fn(async () => {
    await pending
    return new Response(JSON.stringify(payload))
  })
  vi.stubGlobal('fetch', http)
  const first = call()
  await vi.waitFor(() => expect(http).toHaveBeenCalledTimes(1))
  await expect(call()).rejects.toMatchObject({ status: 429 })
  expect(await db.aIUsage.count()).toBe(1)
  release()
  await first
  const user = await db.aIBudget.findFirstOrThrow({
    where: { day: { startsWith: 'user:' } },
  })
  expect(user.requests).toBe(1)
})
it('seeds the monthly ledger from existing usage instead of resetting spending on deployment', async () => {
  await db.aIUsage.create({
    data: {
      ownerId: approved.id,
      jobId: approved.id,
      operation: 'reasoning',
      model: 'synthetic',
      instructions: 'test',
      status: 'SUCCEEDED',
      reservedUsd: 0.2,
      estimatedUsd: 0.15,
    },
  })
  process.env.AI_MONTHLY_BUDGET_USD = '0.2'
  const http = vi.fn()
  vi.stubGlobal('fetch', http)
  await expect(call()).rejects.toThrow('Monthly')
  expect(http).not.toHaveBeenCalled()
})
it('rejects invalid or undersized per-call settings and revoked accounts before any paid HTTP', async () => {
  const http = vi.fn()
  vi.stubGlobal('fetch', http)
  process.env.AI_MAX_CALL_USD = '0.001'
  await expect(call()).rejects.toMatchObject({ status: 503 })
  process.env.AI_MAX_CALL_USD = 'NaN'
  await expect(call()).rejects.toMatchObject({ status: 503 })
  process.env.AI_MAX_CALL_USD = '0.1'
  await db.user.update({
    where: { id: approved.id },
    data: { status: 'INACTIVE' },
  })
  await expect(call()).rejects.toMatchObject({ status: 403 })
  await db.user.update({
    where: { id: approved.id },
    data: { status: 'ACTIVE' },
  })
  expect(http).not.toHaveBeenCalled()
})
