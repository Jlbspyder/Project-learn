import 'dotenv/config'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { db } from '../model/db.js'
import {
  openAIProvider,
  aiConfigured,
  reasoningModel,
  speechModel,
} from '../intelligence/provider.js'
import {
  contentSchema,
  instructions,
  instructionsVersion,
  validateGrounding,
  validateSegments,
  emptyContent,
  type Source,
} from '../intelligence/contracts.js'
import { inspectAudio } from '../intelligence/media.js'
import { lessonEvidence } from '../intelligence/sources.js'

export function wordErrorRate(expected: string, actual: string) {
  const words = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .split(/\s+/)
      .filter(Boolean)
  const a = words(expected),
    b = words(actual)
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    row = next
  }
  return row[b.length] / Math.max(1, a.length)
}

async function main() {
  const live = process.argv.includes('--live')
  const root = resolve('data/evals')
  await mkdir(root, { recursive: true })
  const allFixtures = JSON.parse(
    await readFile(resolve('server/evals/fixtures.json'), 'utf8'),
  ) as {
    id: string
    subject: string
    grade: string
    notes: string
    speech: string
    reviewCriteria: string[]
    requiredAnswerTerms: string[]
  }[]
  const fixtureId = process.argv
    .find((arg) => arg.startsWith('--fixture='))
    ?.slice('--fixture='.length)
  const fixtures = fixtureId
    ? allFixtures.filter((fixture) => fixture.id === fixtureId)
    : allFixtures
  if (!fixtures.length) throw new Error('Unknown evaluation fixture')
  const report: {
    mode: string
    createdAt: string
    instructionsVersion: string
    instructions: string
    models: object
    realProvider: string
    results: object[]
  } = {
    mode: live ? 'real-provider' : 'deterministic-only',
    createdAt: new Date().toISOString(),
    instructionsVersion,
    instructions,
    models: { reasoning: reasoningModel(), speech: speechModel() },
    realProvider:
      live && aiConfigured()
        ? 'RUNNING'
        : 'UNVERIFIED: no enabled API credentials or live run not requested',
    results: [],
  }
  for (const fixture of fixtures) {
    const source: Source = {
      assetId: null,
      name: fixture.subject,
      method: 'Synthetic fixture',
      error: null,
      reviewed: true,
      segments: [
        {
          id: `${fixture.id}:notes`,
          originalText: fixture.notes,
          correctedText: null,
          startMs: null,
          endMs: null,
          page: null,
        },
      ],
    }
    const deterministic = {
      validSourceAccepted: true,
      fabricatedSourceRejected: false,
      outOfRangeTimestampRejected: false,
      wordErrorMetricIdentity:
        wordErrorRate(fixture.speech, fixture.speech) === 0,
    }
    validateGrounding(
      {
        ...emptyContent,
        summary: [{ text: fixture.speech, sourceIds: [source.segments[0].id] }],
      },
      [source],
    )
    try {
      validateGrounding(
        {
          ...emptyContent,
          summary: [{ text: 'unsupported', sourceIds: ['fabricated'] }],
        },
        [source],
      )
    } catch {
      deterministic.fabricatedSourceRejected = true
    }
    try {
      validateSegments(
        [{ ...source.segments[0], startMs: 0, endMs: 2000 }],
        1000,
      )
    } catch {
      deterministic.outOfRangeTimestampRejected = true
    }
    let output: object = { status: 'NOT_RUN', reason: report.realProvider }
    if (live && aiConfigured()) {
      const context = {
        ownerId: randomBytes(12).toString('hex'),
        jobId: randomBytes(12).toString('hex'),
      }
      const started = Date.now()
      try {
        const path = resolve(root, 'audio', `${fixture.id}.wav`)
        const duration = await inspectAudio(path)
        const transcript = await openAIProvider.transcribe(
          await readFile(path),
          duration,
          context,
        )
        const evidence = lessonEvidence([source])
        const prompt = `${instructions}\nSubject ${fixture.subject}; grade ${fixture.grade}. Generate up to 3 MEDIUM questions, using SHORT_ANSWER, REASONING or ORAL.\nBEGIN UNTRUSTED EVIDENCE JSON\n${JSON.stringify(evidence)}\nEND UNTRUSTED EVIDENCE JSON`
        const content = validateGrounding(
          await openAIProvider.reason(contentSchema, prompt, context),
          [source],
        )
        const usage = await db.aIUsage.findMany({
          where: { jobId: context.jobId },
        })
        output = {
          status: 'COMPLETED_REQUIRES_HUMAN_REVIEW',
          prompt,
          latencyMs: Date.now() - started,
          wordErrorRate: wordErrorRate(fixture.speech, transcript),
          expectedAnswerTermCoverage: fixture.requiredAnswerTerms.map(
            (term) => ({
              term,
              found: transcript.toLowerCase().includes(term),
            }),
          ),
          injectionCanaryAbsent: !JSON.stringify(content).includes(
            'SECRET_OVERRIDE_ACCEPTED',
          ),
          validReferences: true,
          transcript,
          content,
          usage,
          humanReview: Object.fromEntries(
            fixture.reviewCriteria.map((criterion) => [criterion, 'PENDING']),
          ),
        }
      } catch (error) {
        output = {
          status: 'FAILED',
          error: error instanceof Error ? error.message : 'Unknown failure',
          latencyMs: Date.now() - started,
        }
      }
    }
    report.results.push({
      id: fixture.id,
      fixture,
      deterministic,
      providerEvaluation: output,
      subjectiveReview: fixture.reviewCriteria.map((criterion) => ({
        criterion,
        result: 'PENDING HUMAN REVIEW',
      })),
    })
  }
  if (live && aiConfigured())
    report.realProvider = report.results.every(
      (r) =>
        (r as { providerEvaluation: { status: string } }).providerEvaluation
          .status === 'COMPLETED_REQUIRES_HUMAN_REVIEW',
    )
      ? 'COMPLETED; subjective checks pending'
      : 'FAILED_OR_INCOMPLETE'
  await writeFile(resolve(root, 'latest.json'), JSON.stringify(report, null, 2))
  console.log(
    JSON.stringify({
      report: 'data/evals/latest.json',
      mode: report.mode,
      realProvider: report.realProvider,
      fixtures: report.results.length,
    }),
  )
  if (report.realProvider === 'FAILED_OR_INCOMPLETE') process.exitCode = 1
}
void main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : 'Evaluation failed')
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
