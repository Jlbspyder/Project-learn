import type { Prisma } from '@prisma/client'
import { db } from '../model/db.js'
import {
  instructions,
  instructionsVersion,
  emptyContent,
  contentSchema,
  sourcesSchema,
  reviewContentSchema,
  settingsSchema,
  validateGrounding,
  validateQuestionSelection,
} from './contracts.js'
import { extractAsset, notesSource, lessonEvidence } from './sources.js'
import { openAIProvider, type IntelligenceProvider } from './provider.js'
import { assertLiveAccess } from './access.js'

export const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue

export async function processNextJob(
  provider: IntelligenceProvider = openAIProvider,
) {
  const job = await db.processingJob.findFirst({
    where: { status: 'QUEUED' },
    orderBy: { createdAt: 'asc' },
  })
  if (!job) return false
  const claim = await db.processingJob.updateMany({
    where: { id: job.id, status: 'QUEUED', attempts: { lt: 3 } },
    data: {
      status: 'RUNNING',
      attempts: { increment: 1 },
      startedAt: new Date(),
      error: null,
    },
  })
  if (!claim.count) return false
  try {
    await assertLiveAccess(job.ownerId)
    const version = await db.lessonVersion.findFirstOrThrow({
      where: { id: job.lessonVersionId, lesson: { teacherId: job.ownerId } },
    })
    const context = { ownerId: job.ownerId, jobId: job.id }
    if (job.kind === 'PREPARE') {
      const assets = await db.asset.findMany({
        where: {
          id: { in: version.assetIds },
          ownerId: job.ownerId,
          lessonId: version.lessonId,
        },
        orderBy: { createdAt: 'asc' },
      })
      if (assets.length !== version.assetIds.length)
        throw new Error('A published source is missing')
      const sources = notesSource(version)
      for (const asset of assets) {
        try {
          sources.push(await extractAsset(asset, provider, context))
        } catch (error) {
          sources.push({
            assetId: asset.id,
            name: asset.originalName,
            method: 'Extraction failed',
            reviewed: false,
            error:
              error instanceof Error
                ? error.message
                : 'Could not extract material',
            segments: [],
          })
        }
      }
      const previous = job.knowledgeId
        ? await db.lessonKnowledge.findUnique({
            where: { id: job.knowledgeId },
          })
        : await db.lessonKnowledge.findUnique({
            where: {
              lessonVersionId_sequence: {
                lessonVersionId: version.id,
                sequence: 1,
              },
            },
          })
      let knowledgeId: string
      if (previous) {
        if (previous.status !== 'DRAFT')
          throw new Error(
            'Approved knowledge cannot be replaced. Create a new revision.',
          )
        const old = sourcesSchema.parse(previous.sources)
        const merged = sources.map(
          (source) =>
            old.find((s) => s.assetId === source.assetId && !s.error) ?? source,
        )
        const changed = await db.lessonKnowledge.updateMany({
          where: {
            id: previous.id,
            revision: previous.revision,
            status: 'DRAFT',
          },
          data: { sources: json(merged), revision: { increment: 1 } },
        })
        if (!changed.count)
          throw new Error('Review changed while processing. Retry.')
        knowledgeId = previous.id
      } else {
        const record = await db.lessonKnowledge.create({
          data: {
            ownerId: job.ownerId,
            lessonId: job.lessonId,
            lessonVersionId: version.id,
            sequence: 1,
            sources: json(sources),
            content: json(emptyContent),
            instructions: instructionsVersion,
          },
        })
        knowledgeId = record.id
      }
      await db.processingJob.update({
        where: { id: job.id },
        data: { knowledgeId },
      })
      if (sources.some((s) => s.error))
        throw new Error(
          'Some sources failed extraction. Review the per-file errors and retry; successful sources and clips are cached.',
        )
    } else {
      const input = job.input as {
        revision: number
        settings: unknown
        questionId: string | null
      }
      const knowledge = await db.lessonKnowledge.findFirstOrThrow({
        where: {
          id: job.knowledgeId!,
          ownerId: job.ownerId,
          status: 'DRAFT',
          revision: input.revision,
        },
      })
      const sources = sourcesSchema.parse(knowledge.sources)
      const evidence = lessonEvidence(sources)
      const settings = settingsSchema.parse(input.settings)
      const prompt = `${instructions}\nInstruction version: ${instructionsVersion}\nTeacher settings: ${JSON.stringify(settings)}\nInclude at least one question of EVERY selected type. Distribute the remaining questions across those types. Never silently omit a selected type.\nLesson: ${JSON.stringify({ subject: version.subjectName, grade: version.gradeBand, title: version.title, objectives: version.objectives })}\nBEGIN UNTRUSTED EVIDENCE JSON\n${JSON.stringify(evidence)}\nEND UNTRUSTED EVIDENCE JSON\n${input.questionId ? 'Generate exactly one replacement question. Other output fields may be empty.' : 'Prepare a grounded lesson review. Return exactly the requested quantity, including every selected type. Never invent facts to fill the quota; if evidence is insufficient, explain this in warnings.'}`
      const result = validateGrounding(
        contentSchema.parse(
          await provider.reason(contentSchema, prompt, {
            ...context,
            reasoningEffort:
              process.env.AI_LESSON_REASONING_EFFORT === 'high'
                ? 'high'
                : 'medium',
          }),
        ),
        sources,
      )
      validateQuestionSelection(result, settings)
      const previous = reviewContentSchema.parse(knowledge.content)
      let content
      if (input.questionId) {
        if (
          result.questions.length !== 1 ||
          !previous.questions.some((q) => q.id === input.questionId)
        )
          throw new Error('A replacement question was not generated')
        content = {
          ...previous,
          warnings: [...new Set([...previous.warnings, ...result.warnings])],
          questions: previous.questions.map((q) =>
            q.id === input.questionId
              ? { ...result.questions[0], id: q.id, status: 'DRAFT' }
              : q,
          ),
        }
      } else {
        content = {
          ...result,
          warnings: [
            ...result.warnings,
            ...sources
              .filter((s) => s.error)
              .map((s) => `Not understood: ${s.name}: ${s.error}`),
          ],
          questions: result.questions.map((q) => ({ ...q, status: 'DRAFT' })),
        }
      }
      reviewContentSchema.parse(content)
      const saved = await db.lessonKnowledge.updateMany({
        where: { id: knowledge.id, revision: input.revision, status: 'DRAFT' },
        data: { content: json(content), revision: { increment: 1 } },
      })
      if (!saved.count)
        throw new Error(
          'The teacher review changed during generation. Results were not applied; generate again after reviewing the latest revision.',
        )
    }
    await db.processingJob.update({
      where: { id: job.id },
      data: { status: 'SUCCEEDED', finishedAt: new Date(), error: null },
    })
  } catch (error) {
    await db.processingJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        finishedAt: new Date(),
        error:
          error instanceof Error
            ? error.message.slice(0, 1000)
            : 'Processing failed',
      },
    })
  }
  return true
}

export async function startProcessingWorker(
  provider: IntelligenceProvider = openAIProvider,
) {
  await db.aIUsage.updateMany({
    where: { status: 'RESERVED' },
    data: { status: 'FAILED_OR_UNKNOWN' },
  })
  // One worker process per deployment. Never automatically replay a potentially charged call.
  await db.processingJob.updateMany({
    where: { status: 'RUNNING' },
    data: {
      status: 'FAILED',
      error:
        'Server interrupted processing. A provider call may have been charged; review usage and retry explicitly.',
      finishedAt: new Date(),
    },
  })
  let active = false
  const timer = setInterval(() => {
    if (active) return
    active = true
    void processNextJob(provider)
      .catch((error) =>
        console.error(
          'Processing worker error',
          error instanceof Error ? error.name : 'Error',
        ),
      )
      .finally(() => {
        active = false
      })
  }, 1500)
  timer.unref()
  return () => clearInterval(timer)
}

// Phase 4 entry point: only explicitly approved, lesson-version-scoped snapshots.
// Callers must authorize access to the published lesson version before calling.
export async function approvedLessonContext(lessonVersionId: string) {
  const record = await db.lessonKnowledge.findFirst({
    where: { lessonVersionId, status: 'APPROVED' },
    orderBy: { sequence: 'desc' },
  })
  if (!record) return null
  const content = reviewContentSchema.parse(record.content)
  return {
    artifactId: record.id,
    lessonVersionId,
    sequence: record.sequence,
    sources: lessonEvidence(sourcesSchema.parse(record.sources)),
    ...content,
    questions: content.questions.filter((q) => q.status === 'APPROVED'),
  }
}
