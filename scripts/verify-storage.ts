import 'dotenv/config'
import { createHash } from 'node:crypto'
import {
  putObject,
  readObject,
  validateStorageConfiguration,
  storageMode,
} from '../server/src/storage.js'

async function main() {
  validateStorageConfiguration()
  if (storageMode() !== 'r2')
    throw new Error('This persistence check requires OBJECT_STORAGE=r2')
  const value = (name: string) =>
    process.argv
      .find((argument) => argument.startsWith(`--${name}=`))
      ?.slice(name.length + 3)
  const digest = (bytes: Buffer) =>
    createHash('sha256').update(bytes).digest('hex')
  if (process.argv.includes('--write')) {
    const bytes = Buffer.from(
      `Learn synthetic storage persistence check ${new Date().toISOString()}`,
    )
    const object = await putObject(bytes)
    if (digest(await readObject(object.key)) !== object.sha256)
      throw new Error('Read-after-write checksum mismatch')
    console.log(
      JSON.stringify({
        mode: 'write-and-read',
        key: object.key,
        sha256: object.sha256,
        next: 'Restart/redeploy the configured environment, then run storage:verify with --key and --sha256. The write/read alone does not prove redeployment persistence.',
      }),
    )
  } else {
    const key = value('key'),
      sha256 = value('sha256')
    if (!key || !sha256 || !/^[a-f0-9]{64}$/.test(sha256))
      throw new Error(
        'Provide --key=<saved-key> --sha256=<saved-checksum>, or explicitly use --write',
      )
    if (digest(await readObject(key)) !== sha256)
      throw new Error('Persistence checksum mismatch')
    console.log(
      'Verified stored bytes in this process. Record the actual restart/redeployment evidence separately.',
    )
  }
}
void main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : 'Storage verification failed',
  )
  process.exitCode = 1
})
