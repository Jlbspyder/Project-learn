import type { Request, Response } from 'express'
import { createHash, randomBytes } from 'node:crypto'
import type { User } from '@prisma/client'
import { z } from 'zod'
import { db } from '../model/db.js'

export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex')
export const token = () => randomBytes(32).toString('hex')
export const avatarUrl = (
  u: Pick<User, 'id' | 'avatarKind' | 'avatarRevision'>,
) =>
  ['PHOTO', 'CARICATURE', 'CHARACTER'].includes(u.avatarKind ?? '')
    ? `/api/teachers/${u.id}/avatar?v=${u.avatarRevision}`
    : null
export const publicUser = (u: User) => ({
  isGuest: u.isGuest,
  id: u.id,
  role: u.role,
  displayName: u.displayName,
  designation: u.designation ?? '',
  teachingSubjects: u.teachingSubjects ?? '',
  avatarUrl: avatarUrl(u),
  avatarRevision: u.avatarRevision,
  email: u.email,
})
export const id = z.string().regex(/^[a-f\d]{24}$/, 'Invalid ID')
export const text = z.string().trim().min(1).max(120)
export const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(8).max(72),
})
export const classroomInput = z.object({ name: text, gradeBand: text })
export const subjectInput = z.object({
  name: text,
  description: z.string().trim().max(2000).default(''),
})
export const pageInput = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
})
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function fail(status: number, message: string): never {
  throw new HttpError(status, message)
}
export type Auth = { user: User; sessionId: string; csrfToken: string }
export const auth = (res: Response): Auth => res.locals.auth
export const teacher = (res: Response) => {
  const { user } = auth(res)
  if (user.role !== 'TEACHER') fail(403, 'Teacher access required')
  return user
}
export async function ownClassroom(res: Response, value: unknown) {
  const classroomId = id.parse(value)
  const user = teacher(res)
  const classroom = await db.classroom.findFirst({
    where: { id: classroomId, teacherId: user.id, status: 'ACTIVE' },
  })
  return classroom ?? fail(404, 'Classroom not found')
}
export const paging = (req: Request) => {
  const { page } = pageInput.parse(req.query)
  return { skip: (page - 1) * 50, take: 50 }
}
export const audit = (actorId: string, action: string, targetId: string) => ({
  actorId,
  action,
  targetId,
})
