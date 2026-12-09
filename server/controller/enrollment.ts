import {
  hash,
  id,
  fail,
  auth,
  ownClassroom,
  paging,
  audit,
} from '../src/http.js'
import { type Request, type Response } from 'express'
import { z } from 'zod'
import { db } from '../model/db.js'

export function createEnrollmentController() {
  const addEnrollment = async (req: Request, res: Response) => {
    const classroom = await ownClassroom(res, req.params.id)
    const { email } = z
      .object({
        email: z
          .email()
          .max(254)
          .transform((value) => value.toLowerCase()),
      })
      .parse(req.body)
    const pupil = await db.user.findFirst({
      where: { email, role: 'PUPIL', status: 'ACTIVE' },
    })
    if (!pupil)
      fail(
        404,
        'No active pupil account matches that email. Check it with the pupil or share an invitation link.',
      )
    await db.$transaction(async (tx) => {
      await tx.enrollment.upsert({
        where: {
          classroomId_pupilId: { classroomId: classroom.id, pupilId: pupil.id },
        },
        create: { classroomId: classroom.id, pupilId: pupil.id },
        update: { status: 'ACTIVE' },
      })
      await tx.auditEvent.create({
        data: audit(
          auth(res).user.id,
          'PUPIL_ENROLLED_BY_TEACHER',
          classroom.id,
        ),
      })
    })
    res.status(201).json({ classroomId: classroom.id })
  }
  const listEnrollments = async (req: Request, res: Response) => {
    const classroom = await ownClassroom(res, req.params.id)
    res.json(
      await db.enrollment.findMany({
        where: { classroomId: classroom.id, status: 'ACTIVE' },
        select: {
          id: true,
          createdAt: true,
          pupil: { select: { id: true, displayName: true } },
        },
        ...paging(req),
      }),
    )
  }

  const removeEnrollment = async (req: Request, res: Response) => {
    const classroom = await ownClassroom(res, req.params.id)
    const pupilId = id.parse(req.params.pupilId)
    await db.$transaction(async (tx) => {
      const result = await tx.enrollment.updateMany({
        where: { classroomId: classroom.id, pupilId, status: 'ACTIVE' },
        data: { status: 'INACTIVE' },
      })
      if (!result.count) fail(404, 'Enrollment not found')
      await tx.auditEvent.create({
        data: audit(auth(res).user.id, 'ENROLLMENT_REMOVED', pupilId),
      })
    })
    res.status(204).end()
  }

  const joinClassroom = async (req: Request, res: Response) => {
    const { user } = auth(res)
    if (user.role !== 'PUPIL') fail(403, 'Pupil access required')
    const { code } = z
      .object({
        code: z
          .string()
          .trim()
          .regex(/^[a-fA-F\d]{24}$/)
          .transform((v) => v.toUpperCase()),
      })
      .parse(req.body)
    const classroomId = await db.$transaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { codeHash: hash(code) },
        include: { classroom: true },
      })
      if (
        !invitation ||
        invitation.revokedAt ||
        invitation.expiresAt <= new Date() ||
        invitation.uses >= invitation.usageLimit ||
        invitation.classroom.status !== 'ACTIVE'
      )
        fail(400, 'Invitation is invalid, expired, revoked or exhausted')
      const existing = await tx.enrollment.findUnique({
        where: {
          classroomId_pupilId: {
            classroomId: invitation.classroomId,
            pupilId: user.id,
          },
        },
      })
      if (existing?.status === 'ACTIVE')
        fail(409, 'Already enrolled in this classroom')
      // Compare-and-increment inside the transaction prevents exceeding the limit.
      const consumed = await tx.invitation.updateMany({
        where: {
          id: invitation.id,
          uses: invitation.uses,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { uses: { increment: 1 } },
      })
      if (!consumed.count) fail(409, 'Invitation changed. Please try again')
      await tx.enrollment.upsert({
        where: {
          classroomId_pupilId: {
            classroomId: invitation.classroomId,
            pupilId: user.id,
          },
        },
        create: { classroomId: invitation.classroomId, pupilId: user.id },
        update: { status: 'ACTIVE' },
      })
      await tx.auditEvent.create({
        data: audit(user.id, 'CLASSROOM_JOINED', invitation.classroomId),
      })
      return invitation.classroomId
    })
    res.status(201).json({ classroomId })
  }

  return { listEnrollments, removeEnrollment, joinClassroom, addEnrollment }
}
