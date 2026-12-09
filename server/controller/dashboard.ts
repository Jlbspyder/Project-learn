import { publicUser, auth } from '../src/http.js'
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
    })
  }

  return { dashboard }
}
