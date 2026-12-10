import type { Request, Response } from 'express'
import { z } from 'zod'
import { db } from '../model/db.js'
import { fail, id, teacher } from '../src/http.js'

const grade = z.enum([
  'Primary 1',
  'Primary 2',
  'Primary 3',
  'Primary 4',
  'Primary 5',
  'Primary 6',
])
const topic = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(120),
  lessonIds: z.array(id).max(30).default([]),
})
export const topicsSchema = z
  .array(topic)
  .max(100)
  .refine(
    (topics) => new Set(topics.map((t) => t.id)).size === topics.length,
    'Each topic must have a unique ID.',
  )
// Only normalize unambiguous primary grades. Never reinterpret age ranges/class names.
export function primaryGrade(value: string) {
  const match = /^(?:primary\s*|p\s*)([1-6])$/i.exec(value.trim())
  return match ? `Primary ${match[1]}` : value.trim()
}
export function assertGradeCompatibility(
  lessonGrade: string,
  classroomGrade: string,
) {
  const lesson = primaryGrade(lessonGrade),
    classroom = primaryGrade(classroomGrade)
  if (
    /^Primary [1-6]$/.test(lesson) &&
    /^Primary [1-6]$/.test(classroom) &&
    lesson !== classroom
  )
    fail(
      400,
      `Choose a ${lesson} classroom for this lesson. Its class level does not match the selected classroom.`,
    )
}
export function createSyllabusController() {
  async function own(res: Response, value: unknown) {
    const user = teacher(res)
    return (
      (await db.syllabus.findFirst({
        where: { id: id.parse(value), teacherId: user.id },
      })) ?? fail(404, 'Syllabus not found')
    )
  }
  return {
    async list(_req: Request, res: Response) {
      const user = teacher(res)
      res.json(
        await db.syllabus.findMany({
          where: { teacherId: user.id },
          orderBy: { updatedAt: 'desc' },
        }),
      )
    },
    async create(req: Request, res: Response) {
      const user = teacher(res)
      const input = z
        .object({ subjectId: id, gradeBand: grade })
        .parse(req.body)
      if (
        !(await db.subject.findFirst({
          where: { id: input.subjectId, teacherId: user.id },
        }))
      )
        fail(404, 'Subject not found')
      res.status(201).json(
        await db.syllabus.upsert({
          where: {
            teacherId_subjectId_gradeBand: { teacherId: user.id, ...input },
          },
          create: { teacherId: user.id, ...input, topics: [] },
          update: {},
        }),
      )
    },
    async update(req: Request, res: Response) {
      const syllabus = await own(res, req.params.id)
      const input = z
        .object({ revision: z.number().int().positive(), topics: topicsSchema })
        .parse(req.body)
      const lessonIds = [...new Set(input.topics.flatMap((t) => t.lessonIds))]
      const lessons = await db.lesson.findMany({
        where: {
          id: { in: lessonIds },
          teacherId: syllabus.teacherId,
          subjectId: syllabus.subjectId,
          status: { not: 'ARCHIVED' },
        },
        select: { id: true, gradeBand: true },
      })
      if (
        lessons.length !== lessonIds.length ||
        lessons.some((l) => primaryGrade(l.gradeBand) !== syllabus.gradeBand)
      )
        fail(
          400,
          'Choose your own lessons with the same subject and class level as this syllabus.',
        )
      const changed = await db.syllabus.updateMany({
        where: {
          id: syllabus.id,
          teacherId: syllabus.teacherId,
          revision: input.revision,
        },
        data: { topics: input.topics, revision: { increment: 1 } },
      })
      if (!changed.count)
        fail(409, 'This syllabus changed. Refresh before saving your topics.')
      res.json(await db.syllabus.findUnique({ where: { id: syllabus.id } }))
    },
    async remove(req: Request, res: Response) {
      const syllabus = await own(res, req.params.id)
      await db.syllabus.deleteMany({
        where: { id: syllabus.id, teacherId: syllabus.teacherId },
      })
      res.status(204).end()
    },
  }
}
