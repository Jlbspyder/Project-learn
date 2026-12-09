import { id, subjectInput, fail, teacher, paging } from '../src/http.js'
import { type Request, type Response } from 'express'
import { db } from '../model/db.js'

export function createSubjectController() {
  const listSubjects = async (req: Request, res: Response) => {
    const user = teacher(res)
    res.json(
      await db.subject.findMany({
        where: { teacherId: user.id },
        orderBy: { createdAt: 'desc' },
        ...paging(req),
      }),
    )
  }

  const createSubject = async (req: Request, res: Response) => {
    const user = teacher(res)
    res.status(201).json(
      await db.subject.create({
        data: { ...subjectInput.parse(req.body), teacherId: user.id },
      }),
    )
  }

  const getSubject = async (req: Request, res: Response) => {
    const user = teacher(res)
    res.json(
      (await db.subject.findFirst({
        where: { id: id.parse(req.params.id), teacherId: user.id },
      })) ?? fail(404, 'Subject not found'),
    )
  }

  const updateSubject = async (req: Request, res: Response) => {
    const user = teacher(res)
    const subjectId = id.parse(req.params.id)
    const result = await db.subject.updateMany({
      where: { id: subjectId, teacherId: user.id },
      data: subjectInput.parse(req.body),
    })
    if (!result.count) fail(404, 'Subject not found')
    res.json(await db.subject.findUnique({ where: { id: subjectId } }))
  }

  return { listSubjects, createSubject, getSubject, updateSubject }
}
