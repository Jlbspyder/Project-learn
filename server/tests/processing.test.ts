import {
  beforeAll,
  afterAll,
  afterEach,
  describe,
  it,
  expect,
  vi,
} from 'vitest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import supertest from 'supertest'
import type { Express } from 'express'
import type { PrismaClient } from '@prisma/client'
import type { IntelligenceProvider } from '../intelligence/provider.js'
import {
  contentSchema,
  emptyContent,
  validateGrounding,
  validateSegments,
  sourcesSchema,
  reviewContentSchema,
  settingsSchema,
} from '../intelligence/contracts.js'

const run = promisify(execFile)
let mongo: MongoMemoryReplSet, db: PrismaClient, app: Express, root: string
type Account = {
  agent: ReturnType<typeof supertest.agent>
  csrf: string
  id: string
}
let teacher: Account, other: Account, pupil: Account
let processNextJob: typeof import('../intelligence/worker.js').processNextJob
let lessonEvidence: typeof import('../intelligence/sources.js').lessonEvidence
let lessonId: string,
  versionId: string,
  knowledgeId: string,
  prepareJobId: string
let originalVersion: unknown
let failTranscription = false,
  transcriptions = 0
const origin = 'http://localhost:5173'
const mutate = (
  account: Account,
  method: 'post' | 'put' | 'patch',
  path: string,
  body: object = {},
) =>
  account.agent[method](path)
    .set('Origin', origin)
    .set('X-CSRF-Token', account.csrf)
    .send(body)
const provider: IntelligenceProvider = {
  async transcribe() {
    transcriptions++
    if (failTranscription && transcriptions % 2 === 0)
      throw new Error('Synthetic provider outage')
    return 'Plants use light and water to grow.'
  },
  async reason(schema, prompt, context) {
    expect(context.reasoningEffort).toBe('medium')
    const evidence = JSON.parse(
      prompt
        .split('BEGIN UNTRUSTED EVIDENCE JSON\n')[1]
        .split('\nEND UNTRUSTED EVIDENCE JSON')[0],
    ) as { id: string }[]
    const sourceIds = [evidence[0].id]
    return schema.parse({
      ...emptyContent,
      summary: [{ text: 'Plants need light and water.', sourceIds }],
      concepts: [{ text: 'Plant growth', sourceIds }],
      terminology: [
        {
          term: 'Growth',
          definition: 'Plants grow using light and water.',
          sourceIds,
        },
      ],
      objectives: [{ text: 'Identify what plants need.', sourceIds }],
      questions: [
        {
          id: 'q1',
          type: 'SHORT_ANSWER',
          difficulty: 'MEDIUM',
          question: 'What do plants need?',
          options: [],
          expectedAnswer: 'Light and water',
          alternatives: ['Water and light'],
          explanation: 'The recording states both.',
          markingCriteria: ['Name light', 'Name water'],
          objective: 'Identify plant needs',
          sourceIds,
        },
      ],
    })
  },
}
function wav() {
  const b = Buffer.alloc(44 + 16000)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(16000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(16000, 40)
  return b
}
const upload = (bytes: Buffer, mime = 'audio/wav', name = 'synthetic.wav') =>
  teacher.agent
    .post(`/api/lessons/${lessonId}/assets`)
    .set('Origin', origin)
    .set('X-CSRF-Token', teacher.csrf)
    .set('Content-Type', mime)
    .set('X-File-Name', name)
    .send(bytes)
async function account(email: string, role: string) {
  const agent = supertest.agent(app)
  const response = await agent
    .post('/api/auth/register')
    .set('Origin', origin)
    .send({
      email,
      role,
      password: 'Processing-demo-password!',
      displayName: 'Synthetic adult demo',
      demoAcknowledged: true,
    })
    .expect(201)
  process.env.AI_TEST_USER_IDS = [
    process.env.AI_TEST_USER_IDS,
    response.body.user.id,
  ]
    .filter(Boolean)
    .join(',')
  return { agent, csrf: response.body.csrfToken, id: response.body.user.id }
}
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'learn-processing-'))
  process.env.MEDIA_ROOT = root
  mongo = await MongoMemoryReplSet.create({
    binary: { version: '7.0.24', downloadDir: resolve('data/bin') },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  process.env.DATABASE_URL = mongo.getUri('processing_test')
  process.env.APP_ORIGIN = origin
  process.env.ALLOW_DEMO_PUPIL_REGISTRATION = 'true'
  await run(
    process.execPath,
    [
      'node_modules/prisma/build/index.js',
      'db',
      'push',
      '--schema',
      'server/model/schema.prisma',
      '--skip-generate',
    ],
    { env: process.env, timeout: 60000 },
  )
  db = (await import('../model/db.js')).db
  lessonEvidence = (await import('../intelligence/sources.js')).lessonEvidence
  app = (await import('../src/app.js')).createApp()
  processNextJob = (await import('../intelligence/worker.js')).processNextJob
  teacher = await account('owner@processing.test', 'TEACHER')
  other = await account('other@processing.test', 'TEACHER')
  pupil = await account('pupil@processing.test', 'PUPIL')
  const subject = (
    await mutate(teacher, 'post', '/api/subjects', { name: 'Science' }).expect(
      201,
    )
  ).body
  lessonId = (
    await mutate(teacher, 'post', '/api/lessons', {
      subjectId: subject.id,
      title: 'Synthetic plant lesson',
      gradeBand: 'Ages 10–12',
      notes: 'Plants use light and water to grow.',
    }).expect(201)
  ).body.id
})
afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.AI_ENABLED
  delete process.env.OPENAI_API_KEY
  delete process.env.AI_DAILY_BUDGET_USD
})
afterAll(async () => {
  await db?.$disconnect()
  await mongo?.stop()
  if (root) await rm(root, { recursive: true, force: true })
})
async function review() {
  return db.lessonKnowledge.findUniqueOrThrow({ where: { id: knowledgeId } })
}

describe('Phase 3 persisted processing and immutable teacher review (mock AI, not intelligence evidence)', () => {
  it('requires enough questions to include every checked type', () => {
    expect(
      settingsSchema.safeParse({
        quantity: 1,
        types: ['SHORT_ANSWER', 'TRUE_FALSE'],
      }).success,
    ).toBe(false)
    expect(
      settingsSchema.parse({
        quantity: 2,
        types: ['SHORT_ANSWER', 'TRUE_FALSE'],
      }).types,
    ).toContain('TRUE_FALSE')
  })
  it('validates real codecs, rejects spoofed/truncated compressed audio and ignores client duration claims', async () => {
    const { ffmpegPath, inspectAudioBytes } =
      await import('../intelligence/media.js')
    const inputPath = join(root, 'source.wav'),
      outputPath = join(root, 'valid.mp3')
    await writeFile(inputPath, wav())
    await run(
      ffmpegPath(),
      [
        '-nostdin',
        '-v',
        'error',
        '-i',
        inputPath,
        '-c:a',
        'libmp3lame',
        outputPath,
      ],
      { windowsHide: true },
    )
    expect(
      await inspectAudioBytes(await readFile(outputPath)),
    ).toBeGreaterThanOrEqual(1000)
    await upload(
      Buffer.from('ID3 not a valid compressed audio stream'),
      'audio/mpeg',
      'fake.mp3',
    ).expect(400)
    const response = await upload(wav())
      .set('X-Duration-Ms', '7200000')
      .expect(201)
    expect(response.body.durationMs).toBe(1000)
    await upload(wav(), 'audio/wav', 'second.wav').expect(201)
    const draft = (
      await teacher.agent.get(`/api/lessons/${lessonId}`).expect(200)
    ).body
    const version = (
      await mutate(teacher, 'post', `/api/lessons/${lessonId}/publish`, {
        revision: draft.revision,
      }).expect(201)
    ).body
    versionId = version.id
    originalVersion = await db.lessonVersion.findUnique({
      where: { id: versionId },
    })
  })
  it('enforces teacher ownership, CSRF and pupil isolation on new processing endpoints', async () => {
    const workspace = await teacher.agent
      .get(`/api/lessons/${lessonId}/processing`)
      .expect(200)
    expect(workspace.body).not.toHaveProperty('usage')
    expect(workspace.body).not.toHaveProperty('models')
    await mutate(other, 'post', `/api/lessons/${lessonId}/processing`, {
      versionId,
    }).expect(404)
    await other.agent.get(`/api/lessons/${lessonId}/processing`).expect(404)
    await pupil.agent.get(`/api/lessons/${lessonId}/processing`).expect(403)
    await mutate(pupil, 'post', `/api/lessons/${lessonId}/processing`, {
      versionId,
    }).expect(403)
    await teacher.agent
      .post(`/api/lessons/${lessonId}/processing`)
      .set('Origin', origin)
      .send({ versionId })
      .expect(403)
  })
  it('returns immediately, deduplicates jobs, persists failure and retries without reprocessing successful clips', async () => {
    prepareJobId = (
      await mutate(teacher, 'post', `/api/lessons/${lessonId}/processing`, {
        versionId,
      }).expect(202)
    ).body.id
    expect(
      (
        await mutate(teacher, 'post', `/api/lessons/${lessonId}/processing`, {
          versionId,
        }).expect(200)
      ).body.id,
    ).toBe(prepareJobId)
    failTranscription = true
    await processNextJob(provider)
    const failed = await db.processingJob.findUniqueOrThrow({
      where: { id: prepareJobId },
    })
    expect(failed.status).toBe('FAILED')
    knowledgeId = failed.knowledgeId!
    failTranscription = false
    await mutate(teacher, 'post', `/api/jobs/${prepareJobId}/retry`).expect(202)
    await processNextJob(provider)
    expect(
      (
        await db.processingJob.findUniqueOrThrow({
          where: { id: prepareJobId },
        })
      ).status,
    ).toBe('SUCCEEDED')
    const before = transcriptions
    await mutate(teacher, 'post', `/api/lessons/${lessonId}/processing`, {
      versionId,
    }).expect(200)
    expect(await processNextJob(provider)).toBe(false)
    expect(transcriptions).toBe(before)
    const sources = sourcesSchema.parse((await review()).sources)
    expect(sources.filter((s) => s.assetId)).toHaveLength(2)
    for (const source of sources.filter((s) => s.assetId)) {
      validateSegments(source.segments, 1000)
      expect(source.segments[0].endMs).toBe(1000)
    }
    expect(await db.sourceExtraction.count()).toBe(4)
  })
  it('preserves original transcripts, rejects fabricated segments and requires teacher source review', async () => {
    const current = await review(),
      sources = sourcesSchema.parse(current.sources)
    await mutate(teacher, 'post', `/api/knowledge/${knowledgeId}/generate`, {
      revision: current.revision,
      settings: {},
    }).expect(400)
    await mutate(teacher, 'put', `/api/knowledge/${knowledgeId}/sources`, {
      revision: current.revision,
      sourceIndex: 1,
      segments: [{ id: 'invented', text: 'tampered' }],
    }).expect(400)
    for (let index = 1; index < sources.length; index++) {
      const record = await review()
      await mutate(teacher, 'put', `/api/knowledge/${knowledgeId}/sources`, {
        revision: record.revision,
        sourceIndex: index,
        segments: sources[index].segments.map((s) => ({
          id: s.id,
          text: 'Plants use water and light to grow.',
        })),
      }).expect(200)
    }
    const machine = await db.sourceExtraction.findFirstOrThrow({
      where: { method: { contains: '20-second' } },
    })
    expect(JSON.stringify(machine.segments)).toContain(
      'Plants use light and water',
    )
    expect(JSON.stringify((await review()).sources)).toContain(
      'Plants use water and light',
    )
  })
  it('generates validated grounded questions, edits/rejects/manual adds and regenerates one question', async () => {
    let current = await review()
    const queued = (
      await mutate(teacher, 'post', `/api/knowledge/${knowledgeId}/generate`, {
        revision: current.revision,
        settings: {
          quantity: 1,
          difficulty: 'MEDIUM',
          types: ['SHORT_ANSWER'],
        },
      }).expect(202)
    ).body
    await processNextJob(provider)
    expect(
      (await db.processingJob.findUniqueOrThrow({ where: { id: queued.id } }))
        .status,
    ).toBe('SUCCEEDED')
    current = await review()
    let content = reviewContentSchema.parse(current.content)
    expect(content.questions[0].status).toBe('DRAFT')
    expect(content.questions[0].markingCriteria).toHaveLength(2)
    await mutate(teacher, 'post', `/api/knowledge/${knowledgeId}/approve`, {
      revision: current.revision,
      acknowledgeWarnings: true,
    }).expect(400)
    const reviewedSources = structuredClone(current.sources)
    await mutate(teacher, 'put', `/api/knowledge/${knowledgeId}/content`, {
      revision: current.revision,
      content: emptyContent,
    }).expect(200)
    current = await review()
    expect(current.status).toBe('DRAFT')
    expect(current.sources).toEqual(reviewedSources)
    expect(current.content).toEqual(emptyContent)
    const regenerated = await mutate(
      teacher,
      'post',
      `/api/knowledge/${knowledgeId}/generate`,
      {
        revision: current.revision,
        settings: {
          quantity: 1,
          difficulty: 'MEDIUM',
          types: ['SHORT_ANSWER'],
        },
      },
    ).expect(202)
    await processNextJob(provider)
    expect(
      (
        await db.processingJob.findUniqueOrThrow({
          where: { id: regenerated.body.id },
        })
      ).status,
    ).toBe('SUCCEEDED')
    current = await review()
    content = reviewContentSchema.parse(current.content)
    expect(content.questions[0].status).toBe('DRAFT')
    const bad = structuredClone(content)
    bad.questions[0].sourceIds = ['made-up-page-and-timestamp']
    await mutate(teacher, 'put', `/api/knowledge/${knowledgeId}/content`, {
      revision: current.revision,
      content: bad,
    }).expect(400)
    content.questions.push({
      ...content.questions[0],
      id: 'manual',
      question: 'Name one plant need.',
      expectedAnswer: 'Water',
      status: 'REJECTED',
    })
    await mutate(teacher, 'put', `/api/knowledge/${knowledgeId}/content`, {
      revision: current.revision,
      content,
    }).expect(200)
    current = await review()
    await mutate(teacher, 'post', `/api/knowledge/${knowledgeId}/generate`, {
      revision: current.revision,
      questionId: 'q1',
      settings: { quantity: 1, types: ['SHORT_ANSWER'] },
    }).expect(202)
    await processNextJob(provider)
    current = await review()
    content = reviewContentSchema.parse(current.content)
    expect(content.questions.find((q) => q.id === 'manual')?.status).toBe(
      'REJECTED',
    )
    content.questions[0].status = 'APPROVED'
    await mutate(teacher, 'put', `/api/knowledge/${knowledgeId}/content`, {
      revision: current.revision,
      content,
    }).expect(200)
  })
  it('freezes approved knowledge, creates supplementary revisions and preserves published lesson versions and audio', async () => {
    let current = await review()
    await mutate(teacher, 'post', `/api/knowledge/${knowledgeId}/approve`, {
      revision: current.revision,
      acknowledgeWarnings: true,
    }).expect(200)
    const approved = await review()
    await mutate(teacher, 'put', `/api/knowledge/${knowledgeId}/content`, {
      revision: approved.revision,
      content: approved.content,
    }).expect(409)
    await mutate(teacher, 'post', `/api/knowledge/${knowledgeId}/generate`, {
      revision: approved.revision,
      settings: {},
    }).expect(409)
    const revised = (
      await mutate(
        teacher,
        'post',
        `/api/knowledge/${knowledgeId}/revise`,
      ).expect(201)
    ).body
    expect(revised.sequence).toBe(2)
    expect(await review()).toEqual(approved)
    expect(
      await db.lessonVersion.findUnique({ where: { id: versionId } }),
    ).toEqual(originalVersion)
    const asset = await db.asset.findFirstOrThrow({ where: { lessonId } })
    expect(await readFile(join(root, asset.storageKey))).toEqual(wav())
    const context = await (
      await import('../intelligence/worker.js')
    ).approvedLessonContext(versionId)
    expect(context?.questions.map((q) => q.id)).toEqual(['q1'])
    for (const endpoint of [
      'sources',
      'content',
      'generate',
      'approve',
      'revise',
    ]) {
      await mutate(
        other,
        endpoint === 'sources' || endpoint === 'content' ? 'put' : 'post',
        `/api/knowledge/${knowledgeId}/${endpoint}`,
        {},
      ).expect(404)
      await mutate(
        pupil,
        endpoint === 'sources' || endpoint === 'content' ? 'put' : 'post',
        `/api/knowledge/${knowledgeId}/${endpoint}`,
        {},
      ).expect(403)
    }
    await mutate(other, 'post', `/api/jobs/${prepareJobId}/retry`).expect(404)
    current = await review()
    expect(current.status).toBe('APPROVED')
  })
  it('rejects timestamp/source spoofing, malformed questions, unsupported pages and oversized/unreviewed contexts deterministically', () => {
    expect(() =>
      validateSegments(
        [
          {
            id: 's',
            originalText: 'x',
            correctedText: null,
            startMs: 1000,
            endMs: 2000,
            page: null,
          },
        ],
        1500,
      ),
    ).toThrow('timestamps')
    expect(() =>
      validateGrounding(
        {
          ...emptyContent,
          summary: [{ text: 'fabricated', sourceIds: ['missing'] }],
        },
        [],
      ),
    ).toThrow('references')
    expect(() =>
      contentSchema.parse({ ...emptyContent, questions: [{ id: 'x' }] }),
    ).toThrow()
    expect(() =>
      lessonEvidence([
        {
          assetId: null,
          name: 'Notes',
          method: 'local',
          reviewed: false,
          error: null,
          segments: [
            {
              id: 's',
              originalText: 'evidence',
              correctedText: null,
              startMs: null,
              endMs: null,
              page: null,
            },
          ],
        },
      ]),
    ).toThrow('Review')
  })
  it('extracts physical PDF pages locally and rejects fabricated scanned-page references', async () => {
    function pdf(text: string) {
      const stream = `BT /F1 16 Tf 30 150 Td (${text}) Tj ET`
      const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ]
      let out = '%PDF-1.4\n'
      const offsets = [0]
      objects.forEach((o, i) => {
        offsets.push(Buffer.byteLength(out))
        out += `${i + 1} 0 obj\n${o}\nendobj\n`
      })
      const xref = Buffer.byteLength(out)
      out += `xref\n0 6\n0000000000 65535 f \n${offsets
        .slice(1)
        .map((n) => `${String(n).padStart(10, '0')} 00000 n `)
        .join(
          '\n',
        )}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
      return Buffer.from(out)
    }
    const textPath = join(root, 'local-text.pdf')
    await writeFile(textPath, pdf('Synthetic educational text'))
    const { pdfPages } = await import('../intelligence/media.js')
    expect((await pdfPages(textPath))[0]).toEqual({
      page: 1,
      text: 'Synthetic educational text',
    })
    const uploaded = (
      await upload(pdf(''), 'application/pdf', 'scan.pdf').expect(201)
    ).body
    const asset = await db.asset.findUniqueOrThrow({
      where: { id: uploaded.id },
    })
    const badVision: IntelligenceProvider = {
      ...provider,
      async reason(schema) {
        return schema.parse({
          pages: [{ page: 99, text: 'Invented page' }],
          warnings: [],
        })
      },
    }
    const { extractAsset } = await import('../intelligence/sources.js')
    await expect(
      extractAsset(asset, badVision, {
        ownerId: teacher.id,
        jobId: prepareJobId,
      }),
    ).rejects.toThrow('page references')
    expect(
      await db.sourceExtraction.count({ where: { assetId: asset.id } }),
    ).toBe(0)
  })
  it('records model, prompt version, tokens, latency and costs, blocks excess spend and preserves unknown-call reservations (mock HTTP)', async () => {
    process.env.AI_ENABLED = 'true'
    process.env.OPENAI_API_KEY = 'synthetic-not-real'
    process.env.AI_DAILY_BUDGET_USD = '4'
    process.env.AI_MONTHLY_BUDGET_USD = '20'
    process.env.AI_USER_MINUTE_REQUEST_LIMIT = '100'
    const payload = {
      status: 'completed',
      model: 'gpt-6.2-astra',
      output: [
        {
          content: [
            { type: 'output_text', text: JSON.stringify(emptyContent) },
          ],
        },
      ],
      usage: { input_tokens: 100, output_tokens: 50 },
    }
    const mocked = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify(payload), {
          headers: { 'x-request-id': 'synthetic-request' },
        }),
    )
    vi.stubGlobal('fetch', mocked)
    const { openAIProvider } = await import('../intelligence/provider.js')
    await openAIProvider.reason(contentSchema, 'synthetic', {
      ownerId: teacher.id,
      jobId: prepareJobId,
    })
    const usage = await db.aIUsage.findFirstOrThrow()
    expect(usage.status).toBe('SUCCEEDED')
    expect(usage.inputTokens).toBe(100)
    expect(usage.outputTokens).toBe(50)
    expect(usage.estimatedUsd).toBeGreaterThan(0)
    expect(usage.instructions).toBe('learn-knowledge-v1')
    expect((await db.aIBudget.findFirstOrThrow()).reservedUsd).toBeCloseTo(
      usage.estimatedUsd!,
    )
    const request = JSON.parse(mocked.mock.calls[0][1].body)
    expect(request.store).toBe(false)
    expect(request.text.format.strict).toBe(true)
    expect(request.reasoning.effort).toBe('high')
    await openAIProvider.reason(contentSchema, 'synthetic tutor', {
      ownerId: teacher.id,
      jobId: prepareJobId,
      reasoningEffort: 'medium',
      maxOutputTokens: 4000,
    })
    const tutorRequest = JSON.parse(mocked.mock.calls[1][1].body)
    expect(tutorRequest.reasoning.effort).toBe('medium')
    expect(tutorRequest.max_output_tokens).toBe(4000)
    mocked.mockRejectedValue(new DOMException('Timeout', 'TimeoutError'))
    await expect(
      openAIProvider.reason(contentSchema, 'synthetic', {
        ownerId: teacher.id,
        jobId: prepareJobId,
      }),
    ).rejects.toThrow('timed out')
    expect((await db.aIBudget.findFirstOrThrow()).reservedUsd).toBeCloseTo(
      usage.estimatedUsd! * 2 + 2,
    )
    await expect(
      openAIProvider.reason(contentSchema, 'synthetic', {
        ownerId: teacher.id,
        jobId: prepareJobId,
      }),
    ).rejects.toThrow('allowance')
    expect(mocked).toHaveBeenCalledTimes(3)
    expect(
      await db.aIUsage.count({ where: { status: 'FAILED_OR_UNKNOWN' } }),
    ).toBe(1)
  })
})
