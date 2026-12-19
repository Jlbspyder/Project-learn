import 'dotenv/config'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { db } from '../server/model/db.js'
import {
  objectPath,
  writeObject,
  readObject,
  validateStorageConfiguration,
} from '../server/src/storage.js'

// Dry-run by default. Preserve DB keys and local originals; retries verify remote bytes.
async function main() {
  const execute = process.argv.includes('--execute')
  const report: { key: string; status: string }[] = []
  const assets = await db.asset.findMany({
    select: { storageKey: true, sha256: true },
  })
  const users = await db.user.findMany({
    select: {
      avatarPhotoKey: true,
      avatarCaricatureKey: true,
      avatarCharacterKey: true,
      avatarPreviewKey: true,
    },
  })
  const keys = new Map(assets.map((asset) => [asset.storageKey, asset.sha256]))
  for (const user of users)
    for (const key of Object.values(user))
      if (key && !keys.has(key)) keys.set(key, '')
  if (execute) {
    process.env.OBJECT_STORAGE = 'r2'
    validateStorageConfiguration()
  }
  const digest = (bytes: Buffer) =>
    createHash('sha256').update(bytes).digest('hex')
  for (const [key, expected] of keys) {
    let bytes: Buffer
    try {
      bytes = await readFile(objectPath(key))
    } catch {
      report.push({ key, status: 'MISSING_LOCAL' })
      continue
    }
    if (expected && digest(bytes) !== expected) {
      report.push({ key, status: 'LOCAL_CHECKSUM_MISMATCH' })
      continue
    }
    if (!execute) {
      report.push({ key, status: 'READY_TO_COPY' })
      continue
    }
    try {
      try {
        await writeObject(key, bytes)
      } catch (error) {
        if (!(
          error &&
          typeof error === 'object' &&
          '$metadata' in error &&
          (error.$metadata as { httpStatusCode?: number }).httpStatusCode ===
            412
        ))
          throw error
      }
      const remote = await readObject(key)
      if (digest(remote) !== digest(bytes)) throw new Error('Checksum mismatch')
      report.push({ key, status: 'VERIFIED_REMOTE' })
    } catch {
      report.push({ key, status: 'COPY_OR_VERIFICATION_FAILED' })
    }
  }
  await mkdir(resolve('data/storage-migration'), { recursive: true })
  await writeFile(
    resolve('data/storage-migration/latest.json'),
    JSON.stringify(
      { execute, createdAt: new Date().toISOString(), report },
      null,
      2,
    ),
  )
  console.log(
    JSON.stringify({
      execute,
      counts: report.reduce<Record<string, number>>(
        (counts, row) => ({
          ...counts,
          [row.status]: (counts[row.status] ?? 0) + 1,
        }),
        {},
      ),
      report: 'data/storage-migration/latest.json',
    }),
  )
  if (report.some((row) => /MISSING|MISMATCH|FAILED/.test(row.status)))
    process.exitCode = 1
}
void main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : 'Migration failed')
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
