import type { Request, Response } from 'express'
import { z } from 'zod'
import { db } from '../model/db.js'
import { ownLesson } from './lesson.js'
import { assertGradeCompatibility } from './syllabus.js'
import { ownClassroom, fail, id, audit } from '../src/http.js'
import {
  instructionsVersion,
  emptyContent,
  sourcesSchema,
  reviewContentSchema,
  settingsSchema,
  validateGrounding,
} from '../intelligence/contracts.js'
import { lessonEvidence, notesSource } from '../intelligence/sources.js'
import { json } from '../intelligence/worker.js'

// A preparation snapshot is private until the explicit classroom publication.
export function matchesDraft(
  lesson: {
    title: string
    description: string
    gradeBand: string
    notes: string
    objectives: string[]
    tutoringInstructions: string
    manualQuestions: unknown
    draftAssetIds: string[]
    subject: { name: string }
  },
  version: {
    title: string
    description: string
    gradeBand: string
    notes: string
    objectives: string[]
    tutoringInstructions: string
    manualQuestions: unknown
    assetIds: string[]
    subjectName: string
  },
) {
  return (
    [
      'title',
      'description',
      'gradeBand',
      'notes',
      'tutoringInstructions',
    ].every((key) => lesson[key as 'title'] === version[key as 'title']) &&
    lesson.subject.name === version.subjectName &&
    JSON.stringify([
      lesson.objectives,
      lesson.manualQuestions,
      lesson.draftAssetIds,
    ]) ===
      JSON.stringify([
        version.objectives,
        version.manualQuestions,
        version.assetIds,
      ])
  )
}
export function createWorkflowController() {
  return {
    async prepare(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      const { revision, writtenOnly } = z
        .object({
          revision: z.number().int().positive(),
          writtenOnly: z.boolean().default(false),
        })
        .parse(req.body)
      if (writtenOnly && (!lesson.notes.trim() || lesson.draftAssetIds.length))
        fail(
          400,
          'Use written review for a lesson with teaching text and no attached files.',
        )
      if (lesson.workflowClassroomId)
        await ownClassroom(res, lesson.workflowClassroomId)
      if (!lesson.notes.trim() && !lesson.draftAssetIds.length)
        fail(
          400,
          'Record your lesson, upload a file or add teaching text first.',
        )
      if (lesson.draftAssetIds.length > 30)
        fail(400, 'Use at most 30 supporting files per lesson.')
      if (
        !writtenOnly &&
        (await db.processingJob.count({
          where: {
            ownerId: lesson.teacherId,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
        })) >= 5
      )
        fail(429, 'Wait for your current preparation to finish.')
      const result = await db.$transaction(async (tx) => {
        const latest = await tx.lessonVersion.findFirst({
          where: { lessonId: lesson.id },
          orderBy: { version: 'desc' },
        })
        const reuse = latest && matchesDraft(lesson, latest)
        const changed = await tx.lesson.updateMany({
          where: { id: lesson.id, revision, status: { not: 'ARCHIVED' } },
          data: {
            revision: { increment: 1 },
            ...(reuse ? {} : { publishedVersion: { increment: 1 } }),
          },
        })
        if (!changed.count)
          fail(409, 'Your saved lesson changed. Refresh before preparing it.')
        const version = reuse
          ? latest
          : await tx.lessonVersion.create({
              data: {
                lessonId: lesson.id,
                version: lesson.publishedVersion + 1,
                title: lesson.title,
                description: lesson.description,
                subjectName: lesson.subject.name,
                gradeBand: lesson.gradeBand,
                objectives: lesson.objectives,
                notes: lesson.notes,
                tutoringInstructions: lesson.tutoringInstructions,
                manualQuestions: json(lesson.manualQuestions),
                assetIds: lesson.draftAssetIds,
              },
            })
        await tx.lesson.update({
          where: { id: lesson.id },
          data: { preparedVersionId: version.id },
        })
        if (writtenOnly) {
          const sources = notesSource(version)
          const summary = sources.flatMap((source) =>
            source.segments.flatMap((segment) => {
              const chunks = []
              for (let at = 0; at < segment.originalText.length; at += 6000) {
                const text = segment.originalText.slice(at, at + 6000).trim()
                if (text) chunks.push({ text, sourceIds: [segment.id] })
              }
              return chunks
            }),
          )
          const content = reviewContentSchema.parse({
            ...emptyContent,
            summary,
          })
          const existing = await tx.lessonKnowledge.findUnique({
            where: {
              lessonVersionId_sequence: {
                lessonVersionId: version.id,
                sequence: 1,
              },
            },
          })
          const knowledge =
            existing ??
            (await tx.lessonKnowledge.create({
              data: {
                ownerId: lesson.teacherId,
                lessonId: lesson.id,
                lessonVersionId: version.id,
                sequence: 1,
                sources: json(sources),
                content: json(content),
                instructions: instructionsVersion,
              },
            }))
          if (existing?.status === 'DRAFT') {
            const old = reviewContentSchema.parse(existing.content)
            if (!old.summary.length && !old.questions.length)
              await tx.lessonKnowledge.update({
                where: { id: existing.id },
                data: { content: json(content), revision: { increment: 1 } },
              })
          }
          return { versionId: version.id, knowledgeId: knowledge.id }
        }
        const job = await tx.processingJob.upsert({
          where: { dedupeKey: `prepare:${version.id}:${instructionsVersion}` },
          update: {},
          create: {
            ownerId: lesson.teacherId,
            lessonId: lesson.id,
            lessonVersionId: version.id,
            kind: 'PREPARE',
            dedupeKey: `prepare:${version.id}:${instructionsVersion}`,
            input: {},
          },
        })
        return { versionId: version.id, job }
      })
      res.status(202).json(result)
    },
    async generate(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      const input = z
        .object({
          knowledgeId: id,
          revision: z.number().int().positive(),
          reviewedSources: z.literal(true),
          settings: settingsSchema.default({
            quantity: 3,
            difficulty: 'MEDIUM',
            types: ['SHORT_ANSWER'],
            objectives: [],
          }),
        })
        .parse(req.body)
      const record =
        (await db.lessonKnowledge.findFirst({
          where: {
            id: input.knowledgeId,
            lessonId: lesson.id,
            ownerId: lesson.teacherId,
          },
        })) ?? fail(404, 'Lesson review not found')
      const dedupeKey = `workflow-generate:${record.id}:${input.revision}`
      const existing = await db.processingJob.findUnique({
        where: { dedupeKey },
      })
      if (existing) return res.json(existing)
      const sources = sourcesSchema
        .parse(record.sources)
        .map((source) => ({ ...source, reviewed: !source.error }))
      try {
        lessonEvidence(sources)
      } catch (error) {
        fail(
          400,
          error instanceof Error
            ? error.message
            : 'Check the lesson materials before continuing.',
        )
      }
      if (
        (await db.processingJob.count({
          where: {
            ownerId: lesson.teacherId,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
        })) >= 5
      )
        fail(429, 'Wait for your current preparation to finish.')
      if (
        await db.processingJob.count({
          where: {
            knowledgeId: record.id,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
        })
      )
        fail(409, 'Preparation is still running. Your completed work is saved.')
      const job = await db.$transaction(async (tx) => {
        const changed = await tx.lessonKnowledge.updateMany({
          where: { id: record.id, revision: input.revision, status: 'DRAFT' },
          data: { sources: json(sources), revision: { increment: 1 } },
        })
        if (!changed.count)
          fail(409, 'Your review changed. Refresh before continuing.')
        return tx.processingJob.create({
          data: {
            ownerId: lesson.teacherId,
            lessonId: lesson.id,
            lessonVersionId: record.lessonVersionId,
            knowledgeId: record.id,
            kind: 'GENERATE',
            dedupeKey,
            input: json({
              revision: input.revision + 1,
              settings: input.settings,
              questionId: null,
            }),
          },
        })
      })
      res.status(202).json(job)
    },
    async publish(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      const input = z
        .object({
          knowledgeId: id,
          revision: z.number().int().positive(),
          classroomId: id,
          reviewed: z.literal(true),
          acknowledgeWarnings: z.boolean().default(false),
          reuse: z.boolean().default(false),
        })
        .parse(req.body)
      const classroom = await ownClassroom(res, input.classroomId)
      const record =
        (await db.lessonKnowledge.findFirst({
          where: {
            id: input.knowledgeId,
            lessonId: lesson.id,
            ownerId: lesson.teacherId,
          },
        })) ?? fail(404, 'Lesson review not found')
      const version = await db.lessonVersion.findUniqueOrThrow({
        where: { id: record.lessonVersionId },
      })
      assertGradeCompatibility(version.gradeBand, classroom.gradeBand)
      if (input.reuse && record.status !== 'APPROVED')
        fail(
          400,
          'Review and publish this lesson before sharing it with another classroom.',
        )
      if (!input.reuse && !matchesDraft(lesson, version))
        fail(
          409,
          'Your materials changed after preparation. Prepare the saved lesson again before publishing.',
        )
      const sources = sourcesSchema.parse(record.sources)
      const content = reviewContentSchema.parse(record.content)
      try {
        lessonEvidence(sources)
        validateGrounding(content, sources)
      } catch (error) {
        fail(
          400,
          error instanceof Error
            ? error.message
            : 'Review the lesson sources before publishing.',
        )
      }
      if (
        !content.summary.length &&
        !content.questions.some((question) => question.status !== 'REJECTED')
      )
        fail(400, 'Add or generate lesson content before publishing.')
      if (
        (sources.some((source) => source.error) || content.warnings.length) &&
        !input.acknowledgeWarnings
      )
        fail(
          400,
          'Review and acknowledge the preparation warnings before publishing.',
        )
      if (
        await db.processingJob.count({
          where: {
            knowledgeId: record.id,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
        })
      )
        fail(409, 'Wait for lesson preparation to finish.')
      const assignment = await db.$transaction(async (tx) => {
        if (record.status === 'DRAFT') {
          const changed = await tx.lessonKnowledge.updateMany({
            where: { id: record.id, revision: input.revision, status: 'DRAFT' },
            data: {
              status: 'APPROVED',
              approvedAt: new Date(),
              revision: { increment: 1 },
              content: json({
                ...content,
                questions: content.questions.map((question) =>
                  question.status === 'DRAFT'
                    ? { ...question, status: 'APPROVED' }
                    : question,
                ),
              }),
            },
          })
          if (!changed.count)
            fail(409, 'Your review changed. Refresh before publishing.')
          await tx.auditEvent.create({
            data: audit(lesson.teacherId, 'KNOWLEDGE_APPROVED', record.id),
          })
        } else if (record.revision !== input.revision)
          fail(409, 'Your review changed. Refresh before publishing.')
        const changed = await tx.lesson.updateMany({
          where: {
            id: lesson.id,
            revision: lesson.revision,
            status: { not: 'ARCHIVED' },
          },
          data: { status: 'PUBLISHED', revision: { increment: 1 } },
        })
        if (!changed.count)
          fail(409, 'Your lesson changed. Refresh before publishing.')
        const assignment = await tx.assignment.upsert({
          where: {
            classroomId_lessonVersionId: {
              classroomId: input.classroomId,
              lessonVersionId: version.id,
            },
          },
          create: {
            classroomId: input.classroomId,
            lessonVersionId: version.id,
          },
          update: {},
        })
        await tx.auditEvent.create({
          data: audit(
            lesson.teacherId,
            'LESSON_PUBLISHED_TO_CLASSROOM',
            assignment.id,
          ),
        })
        return assignment
      })
      res.json(assignment)
    },
  }
}
