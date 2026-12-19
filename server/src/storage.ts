import {
  mkdir,
  writeFile,
  unlink,
  readFile,
  mkdtemp,
  rm,
} from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes, createHash } from 'node:crypto'
import { fail } from './http.js'
import type { Request, Response } from 'express'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'

export function storageMode() {
  const mode =
    process.env.OBJECT_STORAGE ??
    (process.env.NODE_ENV === 'production' ? 'r2' : 'local')
  if (mode !== 'local' && mode !== 'r2')
    throw new Error('OBJECT_STORAGE must be local or r2')
  if (process.env.NODE_ENV === 'production' && mode !== 'r2')
    throw new Error('Production requires private R2 object storage')
  return mode
}
export function r2Client() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } =
    process.env
  if (
    !R2_ACCOUNT_ID ||
    !R2_ACCESS_KEY_ID ||
    !R2_SECRET_ACCESS_KEY ||
    !R2_BUCKET
  )
    throw new Error(
      'Configure R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET',
    )
  if (!/^[a-f0-9]{32}$/i.test(R2_ACCOUNT_ID))
    throw new Error('Invalid R2 account ID')
  return new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
    },
    maxAttempts: 2,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
}
export function validateStorageConfiguration() {
  if (storageMode() === 'r2') r2Client().destroy()
}
const validateKey = (key: string) => {
  if (!/^[a-f\d]{48}$/.test(key)) fail(404, 'File not found')
}

// Private local object storage for development. Never mount this directory as static files.
export const storageRoot = () =>
  resolve(process.env.MEDIA_ROOT ?? 'data/objects')
export const objectPath = (key: string) => {
  validateKey(key)
  return resolve(storageRoot(), key)
}
export async function putObject(bytes: Buffer) {
  const key = randomBytes(24).toString('hex')
  await writeObject(key, bytes)
  return { key, sha256: createHash('sha256').update(bytes).digest('hex') }
}
export async function writeObject(key: string, bytes: Buffer) {
  validateKey(key)
  if (storageMode() === 'local') {
    await mkdir(storageRoot(), { recursive: true })
    await writeFile(objectPath(key), bytes, { flag: 'wx', mode: 0o600 })
    return
  }
  const client = r2Client()
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET!,
        Key: key,
        Body: bytes,
        ContentType: 'application/octet-stream',
        IfNoneMatch: '*',
        Metadata: { sha256: createHash('sha256').update(bytes).digest('hex') },
      }),
    )
  } finally {
    client.destroy()
  }
}
export async function readObject(key: string) {
  validateKey(key)
  if (storageMode() === 'local') return readFile(objectPath(key))
  const client = r2Client()
  try {
    const result = await client.send(
      new GetObjectCommand({ Bucket: process.env.R2_BUCKET!, Key: key }),
    )
    if (!result.Body || (result.ContentLength ?? Infinity) > 100 * 1024 * 1024)
      throw new Error('Stored object is missing or too large')
    return Buffer.from(await result.Body.transformToByteArray())
  } finally {
    client.destroy()
  }
}
export async function deleteObject(key: string) {
  validateKey(key)
  if (storageMode() === 'local') return unlink(objectPath(key))
  const client = r2Client()
  try {
    await client.send(
      new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET!, Key: key }),
    )
  } finally {
    client.destroy()
  }
}
export async function withObjectPath<T>(
  key: string,
  run: (path: string) => Promise<T>,
) {
  if (storageMode() === 'local') return run(objectPath(key))
  const directory = await mkdtemp(join(tmpdir(), 'learn-object-'))
  try {
    const path = join(directory, 'source')
    await writeFile(path, await readObject(key), { mode: 0o600 })
    return await run(path)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
export function objectRange(header: string | undefined, size: number) {
  if (!header) return undefined
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]))
  const end =
    match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start > end ||
    start >= size
  )
    return null
  return { start, end }
}
// Authorization stays in controllers. Never redirect pupils to a bucket URL.
export async function sendObject(req: Request, res: Response, key: string) {
  validateKey(key)
  if (storageMode() === 'local') {
    await new Promise<void>((resolve, reject) =>
      res.sendFile(
        objectPath(key),
        { cacheControl: false, lastModified: false, acceptRanges: true },
        (error) => (error ? reject(error) : resolve()),
      ),
    )
    return
  }
  const client = r2Client()
  try {
    const head = await client.send(
      new HeadObjectCommand({ Bucket: process.env.R2_BUCKET!, Key: key }),
    )
    const size = head.ContentLength
    if (size === undefined) throw new Error('Stored object has no size')
    res.set('Accept-Ranges', 'bytes')
    const range = objectRange(req.get('range'), size)
    if (range === null) {
      res.set('Content-Range', `bytes */${size}`).status(416).end()
      return
    }
    res.status(range ? 206 : 200)
    res.set(
      'Content-Length',
      String(range ? range.end - range.start + 1 : size),
    )
    if (range)
      res.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const result = await client.send(
      new GetObjectCommand({
        Bucket: process.env.R2_BUCKET!,
        Key: key,
        ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}),
      }),
    )
    if (!(result.Body instanceof Readable))
      throw new Error('Stored object stream unavailable')
    await pipeline(result.Body, res)
  } finally {
    client.destroy()
  }
}
export const maxUploadBytes = () =>
  Math.min(100, Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 50)) *
  1024 *
  1024
export const maxDurationMs = () =>
  Math.min(7200, Math.max(1, Number(process.env.MAX_AUDIO_SECONDS) || 3600)) *
  1000

export function inspectUpload(bytes: Buffer, mime: string) {
  const head = bytes.subarray(0, 16)
  const ascii = head.toString('ascii')
  const matches: Record<string, boolean> = {
    'audio/webm': head
      .subarray(0, 4)
      .equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
    'audio/ogg': ascii.startsWith('OggS'),
    'audio/wav': ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WAVE',
    'audio/mpeg':
      ascii.startsWith('ID3') ||
      (head[0] === 0xff && (head[1] & 0xe0) === 0xe0),
    'audio/mp4': ascii.slice(4, 8) === 'ftyp',
    'application/pdf': ascii.startsWith('%PDF-'),
    'application/msword': head
      .subarray(0, 8)
      .equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])),
    'image/png': head
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'image/jpeg': head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff,
    'text/plain':
      !bytes.includes(0) && Buffer.from(bytes.toString('utf8')).equals(bytes),
  }
  if (!bytes.length || !matches[mime])
    fail(400, 'Unsupported file or content does not match its type')
  return mime.startsWith('audio/') ? ('AUDIO' as const) : ('MATERIAL' as const)
}

export function wavDurationMs(bytes: Buffer) {
  let byteRate = 0,
    dataSize = 0
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const kind = bytes.toString('ascii', offset, offset + 4)
    const length = bytes.readUInt32LE(offset + 4)
    if (offset + 8 + length > bytes.length) fail(400, 'WAV file is truncated')
    if (kind === 'fmt ' && length >= 16)
      byteRate = bytes.readUInt32LE(offset + 16)
    if (kind === 'data') dataSize += length
    offset += 8 + length + (length % 2)
  }
  if (!byteRate || !dataSize) fail(400, 'WAV file has no playable audio data')
  return Math.round((dataSize / byteRate) * 1000)
}
