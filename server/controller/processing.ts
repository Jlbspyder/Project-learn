import type { Request, Response } from 'express'
import { z } from 'zod'
import { db } from '../model/db.js'
import { fail, id, teacher, audit } from '../src/http.js'
import { aiConfigured } from '../intelligence/provider.js'
import { assertLiveAccess } from '../intelligence/access.js'
import {
  instructionsVersion,
  sourcesSchema,
  reviewContentSchema,
  settingsSchema,
  validateGrounding,
} from '../intelligence/contracts.js'
import { json } from '../intelligence/worker.js'
import { lessonEvidence } from '../intelligence/sources.js'

async function ownedLesson(res: Response, value: unknown) {
  const user = teacher(res)
  return (
    (await db.lesson.findFirst({
      where: { id: id.parse(value), teacherId: user.id },
    })) ?? fail(404, 'Lesson not found')
  )
}
async function ownedKnowledge(res: Response, value: unknown) {
  const user = teacher(res)
  return (
    (await db.lessonKnowledge.findFirst({
      where: { id: id.parse(value), ownerId: user.id },
    })) ?? fail(404, 'Knowledge review not found')
  )
}
const revisionInput = z.number().int().positive()
async function saveReview(
  record: Awaited<ReturnType<typeof ownedKnowledge>>,
  revision: number,
  data: object,
) {
  const changed = await db.lessonKnowledge.updateMany({
    where: { id: record.id, revision, status: 'DRAFT' },
    data: { ...data, revision: { increment: 1 } },
  })
  if (!changed.count)
    fail(
      409,
      'Review changed or is approved. Reload, or create a new revision.',
    )
  return db.lessonKnowledge.findUniqueOrThrow({ where: { id: record.id } })
}
export function createProcessingController() {
  return {
    async workspace(req: Request, res: Response) {
      const lesson = await ownedLesson(res, req.params.id)
      const [versions, knowledge, jobs] = await Promise.all([
        db.lessonVersion.findMany({
          where: { lessonId: lesson.id },
          orderBy: { version: 'desc' },
        }),
        db.lessonKnowledge.findMany({
          where: { lessonId: lesson.id, ownerId: lesson.teacherId },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        db.processingJob.findMany({
          where: { lessonId: lesson.id, ownerId: lesson.teacherId },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      ])
      const assets = await db.asset.findMany({
        where: { lessonId: lesson.id, ownerId: lesson.teacherId },
        select: {
          id: true,
          kind: true,
          originalName: true,
          mimeType: true,
          durationMs: true,
        },
      })
      let allowed = false
      try {
        await assertLiveAccess(lesson.teacherId)
        allowed = true
      } catch {
        /* No access details exposed. */
      }
      res.json({
        configured: aiConfigured() && allowed,
        lesson: { id: lesson.id, title: lesson.title },
        versions,
        knowledge,
        jobs,
        assets,
      })
    },
    async prepare(req: Request, res: Response) {
      const lesson = await ownedLesson(res, req.params.id)
      const input = z.object({ versionId: id }).parse(req.body)
      const version =
        (await db.lessonVersion.findFirst({
          where: { id: input.versionId, lessonId: lesson.id },
        })) ?? fail(404, 'Published version not found')
      if (version.assetIds.length > 30)
        fail(400, 'Process lessons with at most 30 supporting files')
      const dedupeKey = `prepare:${version.id}:${instructionsVersion}`
      const existing = await db.processingJob.findUnique({
        where: { dedupeKey },
      })
      if (existing) return res.json(existing)
      if (
        (await db.processingJob.count({
          where: {
            ownerId: lesson.teacherId,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
        })) >= 5
      )
        fail(429, 'Wait for your current processing jobs to finish')
      const job = await db.processingJob.create({
        data: {
          ownerId: lesson.teacherId,
          lessonId: lesson.id,
          lessonVersionId: version.id,
          kind: 'PREPARE',
          dedupeKey,
          input: {},
        },
      })
      res.status(202).json(job)
    },
    async retry(req: Request, res: Response) {
      const user = teacher(res)
      const job =
        (await db.processingJob.findFirst({
          where: { id: id.parse(req.params.jobId), ownerId: user.id },
        })) ?? fail(404, 'Job not found')
      const updated = await db.processingJob.updateMany({
        where: { id: job.id, status: 'FAILED', attempts: { lt: 3 } },
        data: { status: 'QUEUED', error: null, finishedAt: null },
      })
      if (!updated.count)
        fail(
          409,
          'Only failed jobs with fewer than three attempts can be retried',
        )
      res.status(202).json({ id: job.id, status: 'QUEUED' })
    },
    async corrections(req: Request, res: Response) {
      const record = await ownedKnowledge(res, req.params.knowledgeId)
      const input = z
        .object({
          revision: revisionInput,
          sourceIndex: z.number().int().nonnegative(),
          segments: z
            .array(z.object({ id: z.string(), text: z.string().max(20000) }))
            .max(500),
        })
        .parse(req.body)
      const sources = sourcesSchema.parse(record.sources),
        source = sources[input.sourceIndex]
      if (
        !source ||
        source.error ||
        source.segments.length !== input.segments.length ||
        new Set(input.segments.map((s) => s.id)).size !==
          input.segments.length ||
        input.segments.some(
          (s) => !source.segments.some((old) => old.id === s.id),
        )
      )
        fail(
          400,
          'Corrections must preserve the original segment IDs and timestamps',
        )
      source.segments = source.segments.map((s) => ({
        ...s,
        correctedText: input.segments.find((c) => c.id === s.id)!.text,
      }))
      source.reviewed = true
      const content = reviewContentSchema.parse(record.content)
      // Correcting evidence invalidates all derived claims and approvals in this draft.
      const invalidated = {
        ...content,
        summary: [],
        concepts: [],
        terminology: [],
        objectives: [],
        questions: [],
        warnings: [
          'Source content changed. Previous derived content was cleared; review the saved material before publishing. Generating new content is optional.',
        ],
      }
      res.json(
        await saveReview(record, input.revision, {
          sources: json(sources),
          content: json(invalidated),
        }),
      )
    },
    async generate(req: Request, res: Response) {
      const record = await ownedKnowledge(res, req.params.knowledgeId)
      const input = z
        .object({
          revision: revisionInput,
          settings: settingsSchema,
          questionId: z.string().max(80).nullable().default(null),
        })
        .parse(req.body)
      if (record.status !== 'DRAFT' || record.revision !== input.revision)
        fail(409, 'Review changed or is approved. Create a new revision.')
      try {
        lessonEvidence(sourcesSchema.parse(record.sources))
      } catch (error) {
        fail(
          400,
          error instanceof Error
            ? error.message
            : 'Review sources before generating',
        )
      }
      if (input.questionId) {
        if (
          !reviewContentSchema
            .parse(record.content)
            .questions.some((q) => q.id === input.questionId)
        )
          fail(404, 'Question not found')
        input.settings.quantity = 1
      }
      const dedupeKey = `generate:${record.id}:${input.revision}`
      const existing = await db.processingJob.findUnique({
        where: { dedupeKey },
      })
      if (existing) return res.json(existing)
      if (
        (await db.processingJob.count({
          where: {
            ownerId: record.ownerId,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
        })) >= 5
      )
        fail(429, 'Wait for your current processing jobs to finish')
      const job = await db.processingJob.create({
        data: {
          ownerId: record.ownerId,
          lessonId: record.lessonId,
          lessonVersionId: record.lessonVersionId,
          knowledgeId: record.id,
          kind: 'GENERATE',
          dedupeKey,
          input: json(input),
        },
      })
      res.status(202).json(job)
    },
    async editContent(req: Request, res: Response) {
      const record = await ownedKnowledge(res, req.params.knowledgeId)
      const input = z
        .object({ revision: revisionInput, content: reviewContentSchema })
        .parse(req.body)
      try {
        validateGrounding(input.content, sourcesSchema.parse(record.sources))
      } catch (error) {
        fail(
          400,
          error instanceof Error ? error.message : 'Invalid source reference',
        )
      }
      res.json(
        await saveReview(record, input.revision, {
          content: json(input.content),
        }),
      )
    },
    async approve(req: Request, res: Response) {
      const record = await ownedKnowledge(res, req.params.knowledgeId)
      const input = z
        .object({ revision: revisionInput, acknowledgeWarnings: z.boolean() })
        .parse(req.body)
      const sources = sourcesSchema.parse(record.sources),
        content = reviewContentSchema.parse(record.content)
      try {
        lessonEvidence(sources)
        validateGrounding(content, sources)
      } catch (error) {
        fail(400, error instanceof Error ? error.message : 'Invalid sources')
      }
      if (
        (!content.summary.length &&
          !content.questions.some((q) => q.status === 'APPROVED')) ||
        content.questions.some((q) => q.status === 'DRAFT')
      )
        fail(
          400,
          'Review each question: approve or reject it before approving this knowledge revision',
        )
      if (
        (content.warnings.length || sources.some((s) => s.error)) &&
        !input.acknowledgeWarnings
      )
        fail(
          400,
          'Acknowledge extraction errors and uncertainty before approving',
        )
      if (
        await db.processingJob.count({
          where: {
            knowledgeId: record.id,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
        })
      )
        fail(409, 'Wait for processing to finish before approving')
      const result = await db.$transaction(async (tx) => {
        const changed = await tx.lessonKnowledge.updateMany({
          where: { id: record.id, status: 'DRAFT', revision: input.revision },
          data: {
            status: 'APPROVED',
            approvedAt: new Date(),
            revision: { increment: 1 },
          },
        })
        if (!changed.count) fail(409, 'Review changed or was already approved')
        await tx.auditEvent.create({
          data: audit(record.ownerId, 'KNOWLEDGE_APPROVED', record.id),
        })
        return tx.lessonKnowledge.findUniqueOrThrow({
          where: { id: record.id },
        })
      })
      res.json(result)
    },
    async revise(req: Request, res: Response) {
      const record = await ownedKnowledge(res, req.params.knowledgeId)
      if (record.status !== 'APPROVED')
        fail(409, 'Only approved knowledge needs a new supplementary revision')
      const latest = await db.lessonKnowledge.findFirstOrThrow({
        where: { lessonVersionId: record.lessonVersionId },
        orderBy: { sequence: 'desc' },
      })
      if (latest.status === 'DRAFT') return res.json(latest)
      const content = reviewContentSchema.parse(record.content)
      res.status(201).json(
        await db.lessonKnowledge.create({
          data: {
            lessonId: record.lessonId,
            lessonVersionId: record.lessonVersionId,
            ownerId: record.ownerId,
            sequence: latest.sequence + 1,
            sources: json(record.sources),
            content: json({
              ...content,
              questions: content.questions.map((q) => ({
                ...q,
                status: q.status === 'REJECTED' ? 'REJECTED' : 'DRAFT',
              })),
            }),
            instructions: instructionsVersion,
          },
        }),
      )
    },
  }
}
