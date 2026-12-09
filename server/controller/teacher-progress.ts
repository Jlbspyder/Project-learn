import type { Request, Response } from 'express'
import { z } from 'zod'
import { db } from '../model/db.js'
import { sessionProgress } from '../model/learning-progress.js'
import { fail, id, ownClassroom } from '../src/http.js'

const querySchema = z.object({
  pupilId: id.optional(),
  assignmentId: id.optional(),
  pupilPage: z.coerce.number().int().min(1).max(100000).default(1),
  lessonPage: z.coerce.number().int().min(1).max(100000).default(1),
})
export async function teacherProgress(req: Request, res: Response) {
  const classroom = await ownClassroom(res, req.params.id)
  const query = querySchema.parse(req.query)
  const enrollmentWhere = {
    classroomId: classroom.id,
    status: 'ACTIVE' as const,
    pupil: { status: 'ACTIVE' as const },
  }
  const assignmentWhere = {
    classroomId: classroom.id,
    status: 'ACTIVE' as const,
  }
  const [pupilCount, lessonCount, enrollments, assignments] = await Promise.all(
    [
      db.enrollment.count({ where: enrollmentWhere }),
      db.assignment.count({ where: assignmentWhere }),
      db.enrollment.findMany({
        where: { ...enrollmentWhere, pupilId: query.pupilId },
        select: { pupil: { select: { id: true, displayName: true } } },
        orderBy: { id: 'asc' },
        skip: query.pupilId ? 0 : (query.pupilPage - 1) * 20,
        take: 20,
      }),
      db.assignment.findMany({
        where: { ...assignmentWhere, id: query.assignmentId },
        select: {
          id: true,
          createdAt: true,
          lessonVersionId: true,
          lessonVersion: {
            select: { title: true, subjectName: true, assetIds: true },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: query.assignmentId ? 0 : (query.lessonPage - 1) * 10,
        take: 10,
      }),
    ],
  )
  if (query.pupilId && !enrollments.length)
    fail(404, 'Enrolled pupil not found in this classroom')
  if (query.assignmentId && !assignments.length)
    fail(404, 'Assigned lesson not found in this classroom')
  const pupilIds = enrollments.map((e) => e.pupil.id)
  const assignmentIds = assignments.map((a) => a.id)
  const [playback, sessions, audio] = await Promise.all([
    db.progress.findMany({
      where: { pupilId: { in: pupilIds }, assignmentId: { in: assignmentIds } },
      select: {
        pupilId: true,
        assignmentId: true,
        assetId: true,
        positionMs: true,
        completed: true,
        lastActivityAt: true,
      },
    }),
    db.tutorSession.findMany({
      where: { pupilId: { in: pupilIds }, assignmentId: { in: assignmentIds } },
    }),
    db.asset.findMany({
      where: {
        id: { in: assignments.flatMap((a) => a.lessonVersion.assetIds) },
        kind: 'AUDIO',
      },
      select: { id: true, originalName: true, durationMs: true },
    }),
  ])
  const audioById = new Map(audio.map((a) => [a.id, a]))
  const playbackByKey = new Map<string, typeof playback>()
  for (const item of playback) {
    const key = `${item.pupilId}:${item.assignmentId}`
    playbackByKey.set(key, [...(playbackByKey.get(key) ?? []), item])
  }
  const sessionByKey = new Map(
    sessions.map((s) => [`${s.pupilId}:${s.assignmentId}:${s.mode}`, s]),
  )
  const now = new Date()
  const rows = enrollments.flatMap(({ pupil }) =>
    assignments.map((assignment) => {
      const key = `${pupil.id}:${assignment.id}`
      // Only audio actually present in this immutable assigned version is included.
      const recordings = assignment.lessonVersion.assetIds.flatMap(
        (assetId) => {
          const asset = audioById.get(assetId)
          if (!asset) return []
          const saved = playbackByKey
            .get(key)
            ?.find((p) => p.assetId === assetId)
          return [
            {
              id: asset.id,
              name: asset.originalName,
              durationMs: asset.durationMs,
              positionMs: saved?.positionMs ?? null,
              ended: saved?.completed ?? false,
              lastActivityAt: saved?.lastActivityAt.toISOString() ?? null,
            },
          ]
        },
      )
      const learn = sessionProgress(sessionByKey.get(`${key}:LEARN`), now)
      const practice = sessionProgress(sessionByKey.get(`${key}:PRACTICE`), now)
      const dates = [
        ...recordings.map((r) => r.lastActivityAt),
        learn.lastActivityAt,
        practice.lastActivityAt,
      ]
        .filter((value): value is string => !!value)
        .sort()
      return {
        pupilId: pupil.id,
        assignmentId: assignment.id,
        recordings,
        learn,
        practice,
        hasActivity:
          recordings.some((r) => r.positionMs !== null) ||
          [learn, practice].some(
            (s) => s.state === 'STARTED' || s.state === 'OPENED',
          ),
        historyUnavailable: [learn, practice].some(
          (s) => s.state === 'EXPIRED',
        ),
        lastActivityAt: dates.at(-1) ?? null,
      }
    }),
  )
  // Recheck access after reading: revoked records must not be returned from a stale projection.
  await ownClassroom(res, classroom.id)
  const [validPupils, validAssignments] = await Promise.all([
    db.enrollment.count({
      where: { ...enrollmentWhere, pupilId: { in: pupilIds } },
    }),
    db.assignment.count({
      where: { ...assignmentWhere, id: { in: assignmentIds } },
    }),
  ])
  if (
    validPupils !== pupilIds.length ||
    validAssignments !== assignmentIds.length
  )
    fail(409, 'Classroom membership changed. Refresh to see current progress.')
  res.json({
    classroom: { id: classroom.id, name: classroom.name },
    pupilCount,
    lessonCount,
    pupils: enrollments.map((e) => e.pupil),
    lessons: assignments.map((a) => ({
      id: a.id,
      title: a.lessonVersion.title,
      subject: a.lessonVersion.subjectName,
      assignedAt: a.createdAt,
    })),
    hasMorePupils: !query.pupilId && query.pupilPage * 20 < pupilCount,
    hasMoreLessons: !query.assignmentId && query.lessonPage * 10 < lessonCount,
    rows,
  })
}
