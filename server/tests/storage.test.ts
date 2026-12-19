import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { mkdtemp, rm, access } from 'node:fs/promises'
import {
  S3Client,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { Readable } from 'node:stream'
import express from 'express'
import supertest from 'supertest'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  storageMode,
  objectRange,
  putObject,
  readObject,
  withObjectPath,
  deleteObject,
  validateStorageConfiguration,
  sendObject,
} from '../src/storage.js'
let directory: string
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'learn-storage-test-'))
  vi.stubEnv('MEDIA_ROOT', directory)
  vi.stubEnv('OBJECT_STORAGE', 'local')
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await rm(directory, { recursive: true, force: true })
})
it('preserves opaque keys and file bytes across a fresh adapter read', async () => {
  const object = await putObject(Buffer.from('synthetic private material'))
  expect(object.key).toMatch(/^[a-f0-9]{48}$/)
  expect((await readObject(object.key)).toString()).toBe(
    'synthetic private material',
  )
  expect(
    await withObjectPath(object.key, async (path) =>
      path.startsWith(directory),
    ),
  ).toBe(true)
  await deleteObject(object.key)
  await expect(readObject(object.key)).rejects.toThrow()
  await expect(readObject('../private')).rejects.toThrow()
})
it('fails closed on ephemeral production storage and absent R2 configuration', () => {
  vi.stubEnv('NODE_ENV', 'production')
  expect(storageMode).toThrow(/requires private R2/)
  vi.stubEnv('OBJECT_STORAGE', 'r2')
  vi.stubEnv('R2_ACCESS_KEY_ID', '')
  expect(validateStorageConfiguration).toThrow(/Configure R2/)
})
it('handles regular, open-ended, suffix and unsatisfiable audio ranges', () => {
  expect(objectRange('bytes=2-5', 10)).toEqual({ start: 2, end: 5 })
  expect(objectRange('bytes=8-', 10)).toEqual({ start: 8, end: 9 })
  expect(objectRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 })
  expect(objectRange('bytes=12-', 10)).toBeNull()
  expect(objectRange('bytes=-0', 10)).toBeNull()
  expect(objectRange('bytes=1-2,4-5', 10)).toBeNull()
})
it('writes private R2 objects, reads across adapter instances and cleans temporary processing files', async () => {
  vi.stubEnv('OBJECT_STORAGE', 'r2')
  vi.stubEnv('R2_ACCOUNT_ID', 'a'.repeat(32))
  vi.stubEnv('R2_ACCESS_KEY_ID', 'synthetic')
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'synthetic')
  vi.stubEnv('R2_BUCKET', 'private-test')
  const bytes = Buffer.from('synthetic private audio')
  const send = vi
    .spyOn(S3Client.prototype, 'send')
    .mockImplementation(async (command) => {
      if (command instanceof PutObjectCommand) {
        expect(command.input.ACL).toBeUndefined()
        expect(command.input.IfNoneMatch).toBe('*')
        return {} as never
      }
      if (command instanceof GetObjectCommand)
        return {
          ContentLength: bytes.length,
          Body: { transformToByteArray: async () => bytes },
        } as never
      throw new Error('Unexpected S3 command')
    })
  const object = await putObject(bytes)
  expect(await readObject(object.key)).toEqual(bytes)
  let temporary = ''
  await withObjectPath(object.key, async (path) => {
    temporary = path
    await access(path)
  })
  await expect(access(temporary)).rejects.toThrow()
  expect(send).toHaveBeenCalledTimes(3)
})
it('streams R2 audio ranges and HEAD without public redirects', async () => {
  vi.stubEnv('OBJECT_STORAGE', 'r2')
  vi.stubEnv('R2_ACCOUNT_ID', 'a'.repeat(32))
  vi.stubEnv('R2_ACCESS_KEY_ID', 'synthetic')
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'synthetic')
  vi.stubEnv('R2_BUCKET', 'private-test')
  const send = vi
    .spyOn(S3Client.prototype, 'send')
    .mockImplementation(async (command) => {
      if (command instanceof HeadObjectCommand)
        return { ContentLength: 10 } as never
      if (command instanceof GetObjectCommand) {
        expect(command.input.Range).toBe('bytes=2-5')
        return { Body: Readable.from(Buffer.from('2345')) } as never
      }
      throw new Error('Unexpected S3 command')
    })
  const app = express()
  app.get('/private', async (req, res) => {
    res.type('text/plain')
    await sendObject(req, res, 'a'.repeat(48))
  })
  const response = await supertest(app)
    .get('/private')
    .set('Range', 'bytes=2-5')
    .expect(206)
  expect(response.text).toBe('2345')
  expect(response.headers['content-range']).toBe('bytes 2-5/10')
  expect(response.headers.location).toBeUndefined()
  await supertest(app)
    .head('/private')
    .expect(200)
    .expect('Content-Length', '10')
  await supertest(app).get('/private').set('Range', 'bytes=50-').expect(416)
  expect(send).toHaveBeenCalledTimes(4)
})
