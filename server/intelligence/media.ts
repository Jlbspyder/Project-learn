import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { maxDurationMs } from '../src/storage.js'
const run = promisify(execFile)
const require = createRequire(import.meta.url)
export const ffmpegPath = () =>
  process.env.FFMPEG_PATH ?? (require('ffmpeg-static') as string)
export const ffprobePath = () =>
  process.env.FFPROBE_PATH ??
  (require('ffprobe-static') as { path: string }).path

export async function inspectAudio(path: string) {
  let info
  try {
    const { stdout } = await run(
      ffprobePath(),
      ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path],
      { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true },
    )
    info = JSON.parse(stdout)
  } catch {
    throw new Error(
      'Audio container could not be read. Upload a valid playable recording.',
    )
  }
  const streams = (info.streams ?? []) as {
    codec_type: string
    codec_name: string
    duration?: string
    sample_rate?: string
    channels?: number
  }[]
  const audio = streams.filter((s) => s.codec_type === 'audio')
  if (
    audio.length !== 1 ||
    streams.some((s) => s.codec_type === 'video') ||
    ![
      'pcm_s16le',
      'pcm_s24le',
      'pcm_f32le',
      'pcm_s32le',
      'pcm_u8',
      'mp3',
      'aac',
      'opus',
      'vorbis',
      'flac',
    ].includes(audio[0].codec_name)
  )
    throw new Error(
      'Recording must contain one supported audio track and no video.',
    )
  // Derive duration from decoded samples for every format, never client/container claims.
  let seconds: number
  try {
    const decoded = await run(
      ffmpegPath(),
      [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-i',
        path,
        '-map',
        '0:a:0',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-t',
        String(maxDurationMs() / 1000 + 1),
        '-f',
        's16le',
        'pipe:1',
      ],
      {
        timeout: 120000,
        maxBuffer: Math.ceil(maxDurationMs() / 1000 + 2) * 32000,
        encoding: 'buffer',
        windowsHide: true,
      },
    )
    seconds = decoded.stdout.length / 32000
  } catch {
    throw new Error(
      'Audio could not be decoded completely. Upload an undamaged recording.',
    )
  }
  if (
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    seconds * 1000 > maxDurationMs()
  )
    throw new Error('Audio is empty or exceeds the configured duration limit.')
  return Math.round(seconds * 1000)
}

export async function inspectAudioBytes(bytes: Buffer) {
  const dir = await mkdtemp(join(tmpdir(), 'learn-inspect-'))
  try {
    const path = join(dir, 'audio')
    await writeFile(path, bytes)
    return await inspectAudio(path)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function audioClip(path: string, startMs: number, endMs: number) {
  const { stdout } = await run(
    ffmpegPath(),
    [
      '-nostdin',
      '-v',
      'error',
      '-ss',
      String(startMs / 1000),
      '-i',
      path,
      '-t',
      String((endMs - startMs) / 1000),
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      '-f',
      'wav',
      'pipe:1',
    ],
    {
      timeout: 30000,
      maxBuffer: 2 * 1024 * 1024,
      encoding: 'buffer',
      windowsHide: true,
    },
  )
  return stdout
}

export async function pdfPages(path: string) {
  const { Worker } = await import('node:worker_threads')
  const pdfModule = import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')
  const bytes = await readFile(path)
  return new Promise<{ page: number; text: string }[]>((resolve, reject) => {
    const worker = new Worker(
      `const { parentPort, workerData } = require('node:worker_threads');
      import(workerData.module).then(async pdf => {
        const loading = pdf.getDocument({ data: new Uint8Array(workerData.bytes), useSystemFonts: true, isEvalSupported: false });
        const doc = await loading.promise;
        if (doc.numPages > 40) throw new Error('PDF exceeds 40-page processing limit');
        const pages = [];
        for (let page = 1; page <= doc.numPages; page++) {
          const text = await (await doc.getPage(page)).getTextContent();
          pages.push({ page, text: text.items.map(item => item.str || '').join(' ') });
        }
        await loading.destroy();
        parentPort.postMessage(pages);
      }).catch(error => parentPort.postMessage({ error: error.message }));`,
      {
        eval: true,
        execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: 256 },
        workerData: { module: pdfModule, bytes },
      },
    )
    const timer = setTimeout(() => {
      void worker.terminate()
      reject(new Error('PDF extraction timed out'))
    }, 30000)
    worker.once('message', (result) => {
      clearTimeout(timer)
      void worker.terminate()
      if (result.error) reject(new Error(result.error))
      else resolve(result)
    })
    worker.once('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
  })
}
