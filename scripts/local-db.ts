import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { MongoMemoryReplSet } from 'mongodb-memory-server'

// Downloads a real MongoDB binary on first use. Data survives this helper stopping.
const dbPath = resolve('data/mongodb')
await mkdir(dbPath, { recursive: true })
const mongo = await MongoMemoryReplSet.create({
  binary: { version: '7.0.24', downloadDir: resolve('data/bin') },
  instanceOpts: [{ port: 27017, dbPath }],
  replSet: { count: 1, name: 'rs0', storageEngine: 'wiredTiger' },
})
console.log(
  'Real local MongoDB ready: mongodb://127.0.0.1:27017/learn?replicaSet=rs0',
)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    void mongo.stop({ doCleanup: false }).then(() => process.exit(0))
  })
