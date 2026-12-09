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
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { db } from '../model/db.js'

export function createInvitationController() {
  const listInvitations = async (req: Request, res: Response) => {
    const classroom = await ownClassroom(res, req.params.id)
    res.json(
      await db.invitation.findMany({
        where: { classroomId: classroom.id },
        select: {
          id: true,
          expiresAt: true,
          revokedAt: true,
          usageLimit: true,
          uses: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        ...paging(req),
      }),
    )
  }

  const createInvitation = async (req: Request, res: Response) => {
    const classroom = await ownClassroom(res, req.params.id)
    const input = z
      .object({
        expiresInHours: z.number().int().min(1).max(168),
        usageLimit: z.number().int().min(1).max(100),
      })
      .parse(req.body)
    const code = randomBytes(12).toString('hex').toUpperCase()
    const invitation = await db.$transaction(async (tx) => {
      const result = await tx.invitation.create({
        data: {
          classroomId: classroom.id,
          codeHash: hash(code),
          revokedAt: null,
          expiresAt: new Date(Date.now() + input.expiresInHours * 3600_000),
          usageLimit: input.usageLimit,
        },
      })
      await tx.auditEvent.create({
        data: audit(auth(res).user.id, 'INVITATION_CREATED', result.id),
      })
      return result
    })
    res
      .status(201)
      .json({ id: invitation.id, code, expiresAt: invitation.expiresAt })
  }

  const revokeInvitation = async (req: Request, res: Response) => {
    const classroom = await ownClassroom(res, req.params.id)
    const invitationId = id.parse(req.params.invitationId)
    await db.$transaction(async (tx) => {
      const result = await tx.invitation.updateMany({
        where: {
          id: invitationId,
          classroomId: classroom.id,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      })
      if (!result.count) fail(404, 'Invitation not found or already revoked')
      await tx.auditEvent.create({
        data: audit(auth(res).user.id, 'INVITATION_REVOKED', invitationId),
      })
    })
    res.status(204).end()
  }

  return { listInvitations, createInvitation, revokeInvitation }
}
