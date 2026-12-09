import { createApp } from './app.js'
import { db } from '../model/db.js'
import { startProcessingWorker } from '../intelligence/worker.js'

await db.$connect()
const stopWorker = await startProcessingWorker()
const server = createApp().listen(
  Number(process.env.PORT ?? 3001),
  '127.0.0.1',
  () => console.log('Learn API ready'),
)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    stopWorker()
    server.close(() => {
      void db.$disconnect().then(() => process.exit(0))
    })
  })
