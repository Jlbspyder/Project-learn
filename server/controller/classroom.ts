import {
  id,
  classroomInput,
  fail,
  auth,
  teacher,
  ownClassroom,
  paging,
} from '../src/http.js'
import { type Request, type Response } from 'express'
import { db } from '../model/db.js'

export function createClassroomController() {
  const listClassrooms = async (req: Request, res: Response) => {
    const { user } = auth(res)
    res.json(
      await db.classroom.findMany({
        where: {
          status: 'ACTIVE',
          ...(user.role === 'TEACHER'
            ? { teacherId: user.id }
            : {
                enrollments: { some: { pupilId: user.id, status: 'ACTIVE' } },
              }),
        },
        orderBy: { createdAt: 'desc' },
        ...paging(req),
      }),
    )
  }

  const createClassroom = async (req: Request, res: Response) => {
    const user = teacher(res)
    res.status(201).json(
      await db.classroom.create({
        data: { ...classroomInput.parse(req.body), teacherId: user.id },
      }),
    )
  }

  const getClassroom = async (req: Request, res: Response) => {
    const classroomId = id.parse(req.params.id)
    const { user } = auth(res)
    const classroom = await db.classroom.findFirst({
      where: {
        id: classroomId,
        status: 'ACTIVE',
        ...(user.role === 'TEACHER'
          ? { teacherId: user.id }
          : { enrollments: { some: { pupilId: user.id, status: 'ACTIVE' } } }),
      },
    })
    if (!classroom) fail(404, 'Classroom not found')
    res.json(classroom)
  }

  const updateClassroom = async (req: Request, res: Response) => {
    const classroom = await ownClassroom(res, req.params.id)
    res.json(
      await db.classroom.update({
        where: { id: classroom.id },
        data: classroomInput.parse(req.body),
      }),
    )
  }

  return { listClassrooms, createClassroom, getClassroom, updateClassroom }
}
