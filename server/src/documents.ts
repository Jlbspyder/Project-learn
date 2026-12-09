import { Worker } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { fail } from './http.js'

export const wordTypes = [
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]

export async function extractWord(
  bytes: Buffer,
  mime: string,
): Promise<string> {
  if (bytes.length > 10 * 1024 * 1024)
    fail(413, 'Word files must be 10 MB or smaller. Use PDF for larger books.')
  if (mime === wordTypes[1]) {
    // Bound the expanded ZIP data before handing a DOCX archive to the parser.
    let end = bytes.length - 22
    while (
      end >= Math.max(0, bytes.length - 65557) &&
      bytes.readUInt32LE(end) !== 0x06054b50
    )
      end--
    if (end < Math.max(0, bytes.length - 65557))
      fail(400, 'Invalid DOCX archive')
    let offset = bytes.readUInt32LE(end + 16),
      expanded = 0
    const count = bytes.readUInt16LE(end + 10)
    if (count > 10000) fail(400, 'Word archive contains too many files')
    for (let index = 0; index < count; index++) {
      if (
        offset + 46 > bytes.length ||
        bytes.readUInt32LE(offset) !== 0x02014b50
      )
        fail(400, 'Invalid DOCX directory')
      expanded += bytes.readUInt32LE(offset + 24)
      if (expanded > 20 * 1024 * 1024)
        fail(
          413,
          'Expanded Word document is too large. Upload it as PDF instead.',
        )
      offset +=
        46 +
        bytes.readUInt16LE(offset + 28) +
        bytes.readUInt16LE(offset + 30) +
        bytes.readUInt16LE(offset + 32)
    }
  }
  const modulePath = createRequire(import.meta.url).resolve('word-extractor')
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      `
      const { parentPort, workerData } = require('node:worker_threads');
      const WordExtractor = require(workerData.modulePath);
      new WordExtractor().extract(Buffer.from(workerData.bytes)).then(doc => {
        const text = [doc.getBody(), doc.getFootnotes(), doc.getEndnotes()].filter(Boolean).join('\\n\\n');
        if (text.length > 1000000) throw new Error('Document text too large');
        parentPort.postMessage(text);
      }).catch(() => process.exit(1));
    `,
      {
        eval: true,
        execArgv: [],
        workerData: { modulePath, bytes },
        resourceLimits: { maxOldGenerationSizeMb: 128 },
      },
    )
    const timer = setTimeout(() => {
      void worker.terminate()
      reject(
        new Error(
          'Word extraction timed out. Save the document as PDF and retry.',
        ),
      )
    }, 10000)
    const failed = () => {
      clearTimeout(timer)
      reject(
        new Error(
          'This Word file could not be read. It may be damaged or password-protected. Save it as PDF and retry.',
        ),
      )
    }
    worker.once('message', (text: string) => {
      clearTimeout(timer)
      resolve(text)
      void worker.terminate()
    })
    worker.once('error', failed)
    worker.once('exit', (code) => {
      if (code !== 0) failed()
    })
  })
}
