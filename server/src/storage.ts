import { mkdir, writeFile, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { fail } from './http.js'

// Private local object storage for development. Never mount this directory as static files.
export const storageRoot = () =>
  resolve(process.env.MEDIA_ROOT ?? 'data/objects')
export const objectPath = (key: string) => {
  if (!/^[a-f\d]{48}$/.test(key)) fail(404, 'File not found')
  return resolve(storageRoot(), key)
}
export async function putObject(bytes: Buffer) {
  const key = randomBytes(24).toString('hex')
  await mkdir(storageRoot(), { recursive: true })
  await writeFile(objectPath(key), bytes, { flag: 'wx', mode: 0o600 })
  return { key, sha256: createHash('sha256').update(bytes).digest('hex') }
}
export const deleteObject = (key: string) => unlink(objectPath(key))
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
