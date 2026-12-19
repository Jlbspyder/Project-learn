import type { Request, Response } from 'express'
import { z } from 'zod'
import {
  topicsSchema,
  primaryGrade,
  assertGradeCompatibility,
} from './syllabus.js'
import { db } from '../model/db.js'
import { extractWord, wordTypes } from '../src/documents.js'
import { inspectAudioBytes } from '../intelligence/media.js'
import {
  id,
  text,
  teacher,
  auth,
  fail,
  paging,
  audit,
  ownClassroom,
  HttpError,
  avatarUrl,
} from '../src/http.js'
import {
  putObject,
  deleteObject,
  inspectUpload,
  maxUploadBytes,
  maxDurationMs,
} from '../src/storage.js'

const question = z.object({
  prompt: z.string().trim().min(1).max(2000),
  expectedAnswer: z.string().trim().max(4000).default(''),
})
const lessonInput = z.object({
  subjectId: id,
  title: text,
  gradeBand: text,
  description: z.string().trim().max(4000).default(''),
  objectives: z.array(z.string().trim().min(1).max(500)).max(30).default([]),
  notes: z.string().trim().max(50000).default(''),
  tutoringInstructions: z.string().trim().max(4000).default(''),
  manualQuestions: z.array(question).max(50).default([]),
  workflowClassroomId: id.nullable().optional(),
})
export async function ownLesson(res: Response, value: unknown) {
  const user = teacher(res)
  return (
    (await db.lesson.findFirst({
      where: {
        id: id.parse(value),
        teacherId: user.id,
        status: { not: 'ARCHIVED' },
      },
      include: { subject: true },
    })) ?? fail(404, 'Lesson not found')
  )
}
const publicAsset = (a: {
  id: string
  kind: string
  originalName: string
  mimeType: string
  size: number
  durationMs: number | null
  extractionStatus: string
  extractedText: string | null
}) => ({
  id: a.id,
  kind: a.kind,
  originalName: a.originalName,
  mimeType: a.mimeType,
  size: a.size,
  durationMs: a.durationMs,
  extractionStatus: a.extractionStatus,
  extractedText: a.extractedText,
})
export async function assignmentAccess(res: Response, value: unknown) {
  const { user } = auth(res)
  const assignment = await db.assignment.findFirst({
    where: {
      id: id.parse(value),
      status: 'ACTIVE',
      lessonVersion: { lesson: { status: { in: ['PUBLISHED', 'ARCHIVED'] } } },
      classroom: {
        status: 'ACTIVE',
        ...(user.role === 'TEACHER'
          ? { teacherId: user.id }
          : { enrollments: { some: { pupilId: user.id, status: 'ACTIVE' } } }),
      },
    },
    include: { lessonVersion: true, classroom: true },
  })
  return assignment ?? fail(404, 'Assignment not found')
}
export function createLessonController() {
  return {
    async list(req: Request, res: Response) {
      const user = teacher(res)
      const subjectId =
        req.query.subjectId === undefined
          ? undefined
          : id.parse(req.query.subjectId)
      const lessons = await db.lesson.findMany({
        where: {
          teacherId: user.id,
          subjectId,
          status: { not: 'ARCHIVED' },
          ...(typeof req.query.search === 'string' && req.query.search.trim()
            ? {
                title: {
                  contains: req.query.search.trim().slice(0, 120),
                  mode: 'insensitive' as const,
                },
              }
            : {}),
          ...(typeof req.query.grade === 'string' && req.query.grade
            ? { gradeBand: req.query.grade.slice(0, 120) }
            : {}),
        },
        include: {
          subject: true,
          assets: {
            select: { id: true, kind: true, mimeType: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
          },
        },
        orderBy:
          req.query.order === 'oldest'
            ? [{ createdAt: 'asc' }, { id: 'asc' }]
            : { updatedAt: 'desc' },
        ...paging(req),
      })
      res.json(
        lessons.map(({ assets, ...lesson }) => ({
          ...lesson,
          uploadedAt: assets[0]?.createdAt ?? null,
          materialTypes: [
            ...new Set(
              assets
                .filter((a) => lesson.draftAssetIds.includes(a.id))
                .map((a) =>
                  a.kind === 'AUDIO'
                    ? 'Audio'
                    : a.mimeType === 'application/pdf'
                      ? 'PDF'
                      : a.mimeType.startsWith('image/')
                        ? 'Image'
                        : 'Document',
                ),
            ),
          ],
        })),
      )
    },
    async remove(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      await db.$transaction(async (tx) => {
        const changed = await tx.lesson.updateMany({
          where: {
            id: lesson.id,
            teacherId: lesson.teacherId,
            revision: lesson.revision,
          },
          data: { status: 'ARCHIVED', revision: { increment: 1 } },
        })
        if (!changed.count) fail(409, 'Lesson changed. Reload before deleting.')
        await tx.auditEvent.create({
          data: audit(lesson.teacherId, 'LESSON_ARCHIVED', lesson.id),
        })
      })
      // Published versions, original objects and existing assignments remain intact.
      res.status(204).end()
    },
    async create(req: Request, res: Response) {
      const user = teacher(res),
        input = lessonInput.parse(req.body)
      if (input.workflowClassroomId)
        await ownClassroom(res, input.workflowClassroomId)
      if (
        !(await db.subject.findFirst({
          where: { id: input.subjectId, teacherId: user.id },
        }))
      )
        fail(404, 'Subject not found')
      res.status(201).json(
        await db.lesson.create({
          data: { ...input, teacherId: user.id, draftAssetIds: [] },
        }),
      )
    },
    async get(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      const assets = await db.asset.findMany({
        where: { id: { in: lesson.draftAssetIds } },
        orderBy: { createdAt: 'asc' },
      })
      const versions = await db.lessonVersion.findMany({
        where: { lessonId: lesson.id },
        select: { id: true, version: true, publishedAt: true },
        orderBy: { version: 'desc' },
      })
      res.json({ ...lesson, assets: assets.map(publicAsset), versions })
    },
    async update(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      const input = lessonInput
        .extend({ revision: z.number().int().positive() })
        .parse(req.body)
      if (input.workflowClassroomId)
        await ownClassroom(res, input.workflowClassroomId)
      if (
        !(await db.subject.findFirst({
          where: { id: input.subjectId, teacherId: lesson.teacherId },
        }))
      )
        fail(404, 'Subject not found')
      const { revision, ...data } = input
      const changed = await db.lesson.updateMany({
        where: { id: lesson.id, revision },
        data: { ...data, revision: { increment: 1 } },
      })
      if (!changed.count) fail(409, 'Draft changed. Reload before saving.')
      res.json(await db.lesson.findUnique({ where: { id: lesson.id } }))
    },
    async upload(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      const bytes: Buffer = req.body
      if (!Buffer.isBuffer(bytes)) fail(400, 'Send the original file bytes')
      if (bytes.length > maxUploadBytes())
        fail(413, 'File exceeds upload limit')
      const mime = (req.get('content-type') ?? '')
        .split(';')[0]
        .toLowerCase()
        .replace('audio/x-wav', 'audio/wav')
      const kind = inspectUpload(bytes, mime)
      const name = z.string().min(1).max(200).parse(req.get('x-file-name'))
      let durationMs: number | null = null
      if (kind === 'AUDIO') {
        try {
          durationMs = await inspectAudioBytes(bytes)
        } catch (error) {
          fail(
            400,
            error instanceof Error ? error.message : 'Audio validation failed',
          )
        }
      }
      if (durationMs && durationMs > maxDurationMs())
        fail(400, 'Recording exceeds the duration limit')
      let wordText: string | null = null
      if (wordTypes.includes(mime)) {
        try {
          wordText = await extractWord(bytes, mime)
        } catch (error) {
          if (error instanceof HttpError) throw error
          fail(
            400,
            error instanceof Error
              ? error.message
              : 'Word document could not be read. Upload a PDF instead.',
          )
        }
      }
      const object = await putObject(bytes)
      try {
        const asset = await db.$transaction(async (tx) => {
          const changed = await tx.lesson.updateMany({
            where: { id: lesson.id, revision: lesson.revision },
            data: { revision: { increment: 1 } },
          })
          if (!changed.count) fail(409, 'Draft changed. Retry the upload.')
          const asset = await tx.asset.create({
            data: {
              ownerId: lesson.teacherId,
              lessonId: lesson.id,
              kind,
              storageKey: object.key,
              sha256: object.sha256,
              originalName: name,
              mimeType: mime,
              size: bytes.length,
              durationMs: kind === 'AUDIO' ? durationMs : null,
              extractedText:
                mime === 'text/plain'
                  ? bytes.toString('utf8').slice(0, 50000)
                  : wordText,
              extractionStatus:
                mime === 'text/plain' || wordText?.trim()
                  ? 'EXTRACTED'
                  : kind === 'MATERIAL'
                    ? 'TEACHER_TEXT_REQUIRED'
                    : 'NOT_APPLICABLE',
            },
          })
          await tx.lesson.update({
            where: { id: lesson.id },
            data: { draftAssetIds: { push: asset.id } },
          })
          return asset
        })
        res.status(201).json(publicAsset(asset))
      } catch (error) {
        await deleteObject(object.key).catch(() =>
          console.error('Orphan upload cleanup failed', object.key),
        )
        throw error
      }
    },
    async detach(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id),
        assetId = id.parse(req.params.assetId)
      const result = await db.lesson.updateMany({
        where: { id: lesson.id, revision: lesson.revision },
        data: {
          draftAssetIds: lesson.draftAssetIds.filter((a) => a !== assetId),
          revision: { increment: 1 },
        },
      })
      if (!result.count) fail(409, 'Draft changed. Retry.')
      // Original bytes are retained for existing published versions.
      res.status(204).end()
    },
    async publish(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      const { revision } = z
        .object({ revision: z.number().int().positive() })
        .parse(req.body)
      if (!lesson.notes && !lesson.draftAssetIds.length)
        fail(400, 'Add lesson text or a recording/material before publishing')
      const version = await db.$transaction(async (tx) => {
        const changed = await tx.lesson.updateMany({
          where: { id: lesson.id, revision },
          data: {
            revision: { increment: 1 },
            publishedVersion: { increment: 1 },
            status: 'PUBLISHED',
          },
        })
        if (!changed.count || revision !== lesson.revision)
          fail(409, 'Draft changed. Reload before publishing.')
        const version = await tx.lessonVersion.create({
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
            manualQuestions: lesson.manualQuestions ?? [],
            assetIds: lesson.draftAssetIds,
          },
        })
        await tx.auditEvent.create({
          data: audit(lesson.teacherId, 'LESSON_PUBLISHED', version.id),
        })
        return version
      })
      res.status(201).json(version)
    },
    async assign(req: Request, res: Response) {
      const lesson = await ownLesson(res, req.params.id)
      const input = z
        .object({
          classroomId: id,
          versionId: id,
          dueAt: z.iso.datetime().nullable().optional(),
        })
        .parse(req.body)
      const classroom = await ownClassroom(res, input.classroomId)
      const version = await db.lessonVersion.findFirst({
        where: { id: input.versionId, lessonId: lesson.id },
      })
      if (!version) fail(404, 'Published version not found')
      assertGradeCompatibility(version.gradeBand, classroom.gradeBand)
      const assignment = await db.$transaction(async (tx) => {
        const assignment = await tx.assignment.create({
          data: {
            classroomId: input.classroomId,
            lessonVersionId: input.versionId,
            dueAt: input.dueAt ? new Date(input.dueAt) : null,
          },
        })
        await tx.auditEvent.create({
          data: audit(lesson.teacherId, 'LESSON_ASSIGNED', assignment.id),
        })
        return assignment
      })
      res.status(201).json(assignment)
    },
    async assignments(req: Request, res: Response) {
      const { user } = auth(res)
      const classroomId =
        req.query.classroomId === undefined
          ? undefined
          : id.parse(req.query.classroomId)
      let assignments = await db.assignment.findMany({
        where: {
          classroomId,
          status: 'ACTIVE',
          lessonVersion: {
            lesson: { status: { in: ['PUBLISHED', 'ARCHIVED'] } },
          },
          classroom: {
            status: 'ACTIVE',
            ...(user.role === 'TEACHER'
              ? { teacherId: user.id }
              : {
                  enrollments: { some: { pupilId: user.id, status: 'ACTIVE' } },
                }),
          },
        },
        include: {
          classroom: {
            select: {
              name: true,
              teacherId: true,
              teacher: {
                select: {
                  id: true,
                  displayName: true,
                  avatarKind: true,
                  avatarRevision: true,
                },
              },
            },
          },
          progress: {
            where: { pupilId: user.id },
            select: { assetId: true, positionMs: true, completed: true },
          },
          lessonVersion: {
            select: {
              title: true,
              subjectName: true,
              gradeBand: true,
              lesson: { select: { subjectId: true } },
              version: true,
              lessonId: true,
              assetIds: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        ...(user.role === 'TEACHER' ? paging(req) : {}),
      })
      if (user.role === 'PUPIL') {
        // Order only already-authorized assignments; never serialize planned topics.
        const syllabuses = await db.syllabus.findMany({
          where: {
            teacherId: {
              in: [...new Set(assignments.map((a) => a.classroom.teacherId))],
            },
          },
        })
        const rank = (assignment: (typeof assignments)[number]) => {
          const syllabus = syllabuses.find(
            (s) =>
              s.teacherId === assignment.classroom.teacherId &&
              s.subjectId === assignment.lessonVersion.lesson.subjectId &&
              s.gradeBand === primaryGrade(assignment.lessonVersion.gradeBand),
          )
          const topics = syllabus
            ? topicsSchema.safeParse(syllabus.topics)
            : null
          const position = topics?.success
            ? topics.data.findIndex((t) =>
                t.lessonIds.includes(assignment.lessonVersion.lessonId),
              )
            : -1
          return position >= 0 ? position : Number.MAX_SAFE_INTEGER
        }
        assignments.sort(
          (a, b) =>
            a.classroom.teacherId.localeCompare(b.classroom.teacherId) ||
            a.lessonVersion.subjectName.localeCompare(
              b.lessonVersion.subjectName,
            ) ||
            rank(a) - rank(b),
        )
        const { skip, take } = paging(req)
        assignments = assignments.slice(skip, skip + take)
      }
      const sessions =
        user.role === 'PUPIL'
          ? await db.tutorSession.findMany({
              where: {
                pupilId: user.id,
                assignmentId: { in: assignments.map((a) => a.id) },
                expiresAt: { gt: new Date() },
              },
              orderBy: { updatedAt: 'desc' },
              select: { id: true, assignmentId: true },
            })
          : []
      const audio = await db.asset.findMany({
        where: {
          id: { in: assignments.flatMap((a) => a.lessonVersion.assetIds) },
          kind: 'AUDIO',
        },
        select: { id: true },
      })
      res.json(
        assignments.map((assignment) => {
          const recordingIds = assignment.lessonVersion.assetIds.filter(
            (assetId) => audio.some((a) => a.id === assetId),
          )
          const resume = sessions.find(
            (session) => session.assignmentId === assignment.id,
          )
          const listened =
            recordingIds.length > 0 &&
            recordingIds.every((assetId) =>
              assignment.progress.some(
                (progress) =>
                  progress.assetId === assetId && progress.completed,
              ),
            )
          return {
            ...assignment,
            classroom: {
              ...assignment.classroom,
              teacher: {
                displayName: assignment.classroom.teacher.displayName,
                avatarUrl: avatarUrl(assignment.classroom.teacher),
              },
            },
            learningState: listened
              ? 'LISTENED'
              : assignment.progress.length || resume
                ? 'ONGOING'
                : 'NEW',
            resumeSessionId: resume?.id ?? null,
          }
        }),
      )
    },
    async assignment(req: Request, res: Response) {
      const assignment = await assignmentAccess(res, req.params.id)
      const assets = await db.asset.findMany({
        where: { id: { in: assignment.lessonVersion.assetIds } },
        orderBy: { createdAt: 'asc' },
      })
      const progress = await db.progress.findMany({
        where: { assignmentId: assignment.id, pupilId: auth(res).user.id },
      })
      const {
        tutoringInstructions: _instructions,
        manualQuestions,
        ...version
      } = assignment.lessonVersion
      void _instructions
      const questions = z
        .array(question)
        .parse(manualQuestions)
        .map((q) => ({ prompt: q.prompt }))
      res.json({
        id: assignment.id,
        classroomName: assignment.classroom.name,
        teacher: await db.user
          .findUnique({
            where: { id: assignment.classroom.teacherId },
            select: {
              id: true,
              displayName: true,
              avatarKind: true,
              avatarRevision: true,
            },
          })
          .then((user) =>
            user
              ? { displayName: user.displayName, avatarUrl: avatarUrl(user) }
              : null,
          ),
        dueAt: assignment.dueAt,
        lessonVersion: { ...version, manualQuestions: questions },
        assets: assets.map(publicAsset),
        progress,
      })
    },
    async progress(req: Request, res: Response) {
      const { user } = auth(res)
      if (user.role !== 'PUPIL') fail(403, 'Pupil access required')
      const assignment = await assignmentAccess(res, req.params.id)
      const input = z
        .object({
          assetId: id,
          positionMs: z.number().int().min(0).max(maxDurationMs()),
          completed: z.boolean().default(false),
        })
        .parse(req.body)
      if (!assignment.lessonVersion.assetIds.includes(input.assetId))
        fail(404, 'Recording not found')
      const asset = await db.asset.findFirst({
        where: { id: input.assetId, kind: 'AUDIO' },
      })
      if (!asset) fail(404, 'Recording not found')
      if (asset.durationMs && input.positionMs > asset.durationMs + 1000)
        fail(400, 'Position exceeds recording duration')
      const key = {
        pupilId: user.id,
        assignmentId: assignment.id,
        assetId: input.assetId,
      }
      res.json(
        await db.progress.upsert({
          where: { pupilId_assignmentId_assetId: key },
          create: {
            ...key,
            positionMs: input.positionMs,
            completed: input.completed,
          },
          update: {
            positionMs: input.positionMs,
            ...(input.completed ? { completed: true } : {}),
          },
        }),
      )
    },
  }
}
