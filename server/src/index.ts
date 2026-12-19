import { createApp } from './app.js'
import { db } from '../model/db.js'
import { startProcessingWorker } from '../intelligence/worker.js'
import { startupMessage } from './errors.js'
import { validateStorageConfiguration } from './storage.js'

try {
  validateStorageConfiguration()
  await db.$connect()
  const stopWorker = await startProcessingWorker()
  const server = createApp().listen(
    Number(process.env.PORT ?? 3001),
    process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
    () => console.log('Learn API ready'),
  )
  server.on('error', (error) => {
    stopWorker()
    console.error(startupMessage(error, process.env.NODE_ENV !== 'production'))
    void db.$disconnect().finally(() => {
      process.exitCode = 1
    })
  })
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.on(signal, () => {
      stopWorker()
      server.close(() => {
        void db.$disconnect().then(() => process.exit(0))
      })
    })
} catch (error) {
  console.error(startupMessage(error, process.env.NODE_ENV !== 'production'))
  await db.$disconnect()
  process.exitCode = 1
}
