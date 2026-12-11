import { publicUser, auth, teacher, text } from '../src/http.js'
import { z } from 'zod'
import { type Request, type Response } from 'express'
import { db } from '../model/db.js'

export function createDashboardController() {
  const dashboard = async (_req: Request, res: Response) => {
    const { user } = auth(res)
    const classrooms =
      user.role === 'TEACHER'
        ? { teacherId: user.id, status: 'ACTIVE' as const }
        : {
            status: 'ACTIVE' as const,
            enrollments: {
              some: { pupilId: user.id, status: 'ACTIVE' as const },
            },
          }
    res.json({
      user: publicUser(user),
      classroomCount: await db.classroom.count({ where: classrooms }),
      subjectCount:
        user.role === 'TEACHER'
          ? await db.subject.count({ where: { teacherId: user.id } })
          : null,
      lessonCount:
        user.role === 'TEACHER'
          ? await db.lesson.count({
              where: { teacherId: user.id, status: { not: 'ARCHIVED' } },
            })
          : null,
      pupilCount:
        user.role === 'TEACHER'
          ? (
              await db.enrollment.findMany({
                where: {
                  status: 'ACTIVE',
                  pupil: { status: 'ACTIVE' },
                  classroom: classrooms,
                },
                distinct: ['pupilId'],
                select: { pupilId: true },
              })
            ).length
          : null,
    })
  }

  const profile = async (req: Request, res: Response) => {
    const user = teacher(res)
    const input = z
      .object({
        displayName: text,
        designation: z.string().trim().max(120).default(''),
        teachingSubjects: z.string().trim().max(500).default(''),
      })
      .parse(req.body)
    res.json(
      publicUser(await db.user.update({ where: { id: user.id }, data: input })),
    )
  }
  return { dashboard, profile }
}
