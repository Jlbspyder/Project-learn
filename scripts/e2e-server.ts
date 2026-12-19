import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'

const mongo = await MongoMemoryReplSet.create({
  binary: { version: '7.0.24', downloadDir: resolve('data/bin') },
  replSet: { count: 1, storageEngine: 'wiredTiger' },
})
process.env.DATABASE_URL = mongo.getUri('e2e')
process.env.APP_ORIGIN = 'http://localhost:5174'
process.env.ALLOW_DEMO_PUPIL_REGISTRATION = 'true'
const mediaRoot = await mkdtemp(join(tmpdir(), 'learn-e2e-media-'))
process.env.MEDIA_ROOT = mediaRoot
process.env.OBJECT_STORAGE = 'local'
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
const { createApp } = await import('../server/src/app.js')
const { db } = await import('../server/model/db.js')
const { tutorFixtureProvider } =
  await import('../server/tests/tutor-fixture.js')
process.env.AI_ENABLED = 'false'
process.env.TUTOR_DEMO_ENABLED = 'true'
const { startProcessingWorker } =
  await import('../server/intelligence/worker.js')
const { workflowFixtureProvider } =
  await import('../server/tests/workflow-fixture.js')
const stopWorker = await startProcessingWorker(workflowFixtureProvider)
const app = createApp({
  avatarGenerator: async () =>
    (await import('../server/tests/avatar-fixture.js')).avatarFixture(),
  tutorProvider: tutorFixtureProvider,
  requestLimit: 10000,
})
// Disposable test harness only: fake providers, no key, synthetic registered fixtures.
const server = createServer(async (req, res) => {
  process.env.AI_TEST_USER_IDS = (
    await db.user.findMany({ where: { isGuest: false }, select: { id: true } })
  )
    .map((user) => user.id)
    .join(',')
  app(req, res)
}).listen(3002, '127.0.0.1', () => console.log('E2E API ready'))
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    stopWorker()
    server.close(() => {
      void db
        .$disconnect()
        .then(() => mongo.stop())
        .then(() => rm(mediaRoot, { recursive: true, force: true }))
        .then(() => process.exit(0))
    })
  })
