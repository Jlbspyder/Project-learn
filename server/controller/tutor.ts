import type { Request, Response } from 'express'
import { z } from 'zod'
import { db } from '../model/db.js'
import { auth, fail, id } from '../src/http.js'
import { assignmentAccess } from './lesson.js'
import { json } from '../intelligence/worker.js'
import { publicReply } from '../intelligence/tutor-contracts.js'
import {
  activityAnswerSchema,
  gradeActivity,
  validateActivityState,
} from '../intelligence/activity-grading.js'
import {
  generateTutorReply,
  tutorLessonContext,
  type TutorTurn,
} from '../intelligence/tutor.js'
import {
  aiConfigured,
  type IntelligenceProvider,
} from '../intelligence/provider.js'
import type { TutorSession } from '@prisma/client'

const modeSchema = z.enum(['LEARN', 'PRACTICE'])
const requestSchema = z.object({
  requestId: z.uuid(),
  revision: z.number().int().positive(),
})
const turns = (session: TutorSession) => session.turns as unknown as TutorTurn[]
const active = (session: TutorSession) => session.expiresAt > new Date()
function enabled(res: Response) {
  if (auth(res).user.role !== 'PUPIL') fail(403, 'Pupil access required')
  if (process.env.TUTOR_DEMO_ENABLED !== 'true')
    fail(503, 'Interactive learning is not enabled yet.')
}
async function owned(req: Request, res: Response) {
  enabled(res)
  const session = await db.tutorSession.findFirst({
    where: { id: id.parse(req.params.sessionId), pupilId: auth(res).user.id },
  })
  if (!session || !active(session))
    fail(404, 'Learning session not found or expired. Open the lesson again.')
  const assignment = await assignmentAccess(res, session.assignmentId)
  if (
    !(await db.lessonKnowledge.findFirst({
      where: {
        id: session.knowledgeId,
        lessonVersionId: assignment.lessonVersionId,
        status: 'APPROVED',
        ownerId: assignment.classroom.teacherId,
      },
    }))
  )
    fail(404, 'Approved lesson activity not found')
  if (session.busyUntil && session.busyUntil <= new Date()) {
    await db.tutorSession.updateMany({
      where: {
        id: session.id,
        revision: session.revision,
        busyUntil: session.busyUntil,
      },
      data: { busyUntil: null, revision: { increment: 1 } },
    })
    return db.tutorSession.findUniqueOrThrow({ where: { id: session.id } })
  }
  return session
}
async function view(session: TutorSession) {
  const history = turns(session)
  const turn = history.at(-1)
  const context = await tutorLessonContext(
    session.knowledgeId,
    turn?.prompt ?? '',
  )
  const sourceIds = new Set(
    turn
      ? [
          ...turn.reply.blocks.flatMap((b) => b.sourceIds),
          ...(turn.reply.activity?.sourceIds ?? []),
        ]
      : [],
  )
  const submission = turn?.submissions.at(-1)
  return {
    id: session.id,
    revision: session.revision,
    mode: session.mode,
    step: session.step,
    turnCount: history.length,
    expiresAt: session.expiresAt,
    busy: !!session.busyUntil && session.busyUntil > new Date(),
    lesson: {
      title: context.title,
      subject: context.subject,
      grade: context.grade,
    },
    current: turn
      ? {
          prompt: turn.prompt,
          reply: publicReply(turn.reply),
          feedback:
            submission && !turn?.retrying
              ? {
                  correct: submission.correct,
                  choiceId: submission.choiceId,
                  explanation:
                    submission.correct === null
                      ? 'Your exploration has been saved. It is not automatically graded. Discuss what you noticed with your teacher.'
                      : turn.reply.activity!.explanation,
                }
              : null,
          hint: turn.hintsUsed ? turn.reply.activity?.hint : null,
          activityState: turn.activityState ?? null,
          attempts: turn.submissions.length,
          continued: turn.continued,
        }
      : null,
    evidence: context.evidence
      .filter((s) => sourceIds.has(s.id))
      .map((s) => ({
        id: s.id,
        assetId: s.assetId,
        page: s.page,
        startMs: s.startMs,
        endMs: s.endMs,
      })),
  }
}
export function createTutorController(provider?: IntelligenceProvider) {
  return {
    async open(req: Request, res: Response) {
      enabled(res)
      const input = z.object({ mode: modeSchema }).parse(req.body)
      const assignment = await assignmentAccess(res, req.params.id)
      const knowledge = await db.lessonKnowledge.findFirst({
        where: {
          lessonVersionId: assignment.lessonVersionId,
          status: 'APPROVED',
        },
        orderBy: { sequence: 'desc' },
      })
      if (!knowledge)
        fail(
          409,
          'Your teacher needs to approve the lesson review before interactive learning is available.',
        )
      let session = await db.tutorSession.upsert({
        where: {
          pupilId_assignmentId_mode: {
            pupilId: auth(res).user.id,
            assignmentId: assignment.id,
            mode: input.mode,
          },
        },
        create: {
          pupilId: auth(res).user.id,
          assignmentId: assignment.id,
          knowledgeId: knowledge.id,
          mode: input.mode,
          busyUntil: null,
          turns: [],
          expiresAt: new Date(Date.now() + 7 * 86400000),
        },
        update: {},
      })
      if (!active(session))
        session = await db.tutorSession.update({
          where: { id: session.id },
          data: {
            turns: [],
            step: 0,
            busyUntil: null,
            revision: { increment: 1 },
            knowledgeId: knowledge.id,
            expiresAt: new Date(Date.now() + 7 * 86400000),
          },
        })
      res.json(await view(session))
    },
    async get(req: Request, res: Response) {
      res.json(await view(await owned(req, res)))
    },
    async ask(req: Request, res: Response) {
      const session = await owned(req, res)
      const input = requestSchema
        .extend({ question: z.string().trim().min(1).max(1000) })
        .parse(req.body)
      const existing = await db.tutorRequest.findUnique({
        where: {
          sessionId_requestId: {
            sessionId: session.id,
            requestId: input.requestId,
          },
        },
      })
      if (existing) {
        if (existing.status === 'SUCCEEDED')
          return res.json(await view(session))
        fail(
          409,
          'This request was already started. Refresh your session before trying again.',
        )
      }
      if (turns(session).length >= 12)
        fail(
          409,
          'This session is full. Return to your lesson or use the other learning mode.',
        )
      if (!provider && !aiConfigured())
        fail(
          503,
          'The tutor is unavailable right now. You can still read and listen to your lesson.',
        )
      const request = await db.$transaction(async (tx) => {
        const claim = await tx.tutorSession.updateMany({
          where: {
            id: session.id,
            revision: input.revision,
            OR: [{ busyUntil: null }, { busyUntil: { lt: new Date() } }],
          },
          data: {
            busyUntil: new Date(Date.now() + 240000),
            revision: { increment: 1 },
          },
        })
        if (!claim.count)
          fail(
            409,
            'Your session changed or is working on another question. Refresh and try again.',
          )
        return tx.tutorRequest.create({
          data: { sessionId: session.id, requestId: input.requestId },
        })
      })
      try {
        const context = await tutorLessonContext(
          session.knowledgeId,
          input.question,
        )
        const reply = await generateTutorReply(
          context,
          session.mode,
          turns(session),
          input.question,
          session.pupilId,
          request.id,
          provider,
        )
        // Recheck enrollment after the paid request; access may have been revoked meanwhile.
        await assignmentAccess(res, session.assignmentId)
        const updated = await db.$transaction(async (tx) => {
          const changed = await tx.tutorSession.updateMany({
            where: { id: session.id, revision: input.revision + 1 },
            data: {
              turns: json([
                ...turns(session),
                {
                  prompt: input.question,
                  lastActivityAt: new Date().toISOString(),
                  retriesUsed: 0,
                  reply,
                  submissions: [],
                  hintsUsed: false,
                  continued: false,
                },
              ]),
              step: 0,
              busyUntil: null,
              revision: { increment: 1 },
            },
          })
          if (!changed.count)
            fail(409, 'The session changed. Refresh to see the latest review.')
          await tx.tutorRequest.update({
            where: { id: request.id },
            data: { status: 'SUCCEEDED' },
          })
          return tx.tutorSession.findUniqueOrThrow({
            where: { id: session.id },
          })
        })
        res.json(await view(updated))
      } catch (error) {
        await db.tutorRequest.update({
          where: { id: request.id },
          data: { status: 'FAILED' },
        })
        await db.tutorSession.updateMany({
          where: { id: session.id, revision: input.revision + 1 },
          data: { busyUntil: null },
        })
        if (error && typeof error === 'object' && 'status' in error) throw error
        if (
          error instanceof Error &&
          error.message.startsWith('Daily AI spending reservation limit')
        )
          fail(
            429,
            'The tutor has reached its daily allowance. Please try tomorrow. You can still read and listen to your lessons.',
          )
        if (
          error instanceof Error &&
          error.message.startsWith('OpenAI API credit')
        )
          fail(
            503,
            'The tutor is temporarily unavailable. Please let your teacher know. You can still read and listen to your lessons.',
          )
        fail(
          502,
          'The tutor could not prepare a reliable response. Please refresh, then try again. Your lesson is still available.',
        )
      }
    },
    async interact(req: Request, res: Response) {
      const session = await owned(req, res)
      const input = requestSchema
        .extend({
          action: z.enum([
            'CHECK',
            'HINT',
            'CONTINUE',
            'RETRY',
            'BACK',
            'SAVE',
          ]),
          choiceId: z.string().max(30).optional(),
          answer: activityAnswerSchema.optional(),
        })
        .parse(req.body)
      const existing = await db.tutorRequest.findUnique({
        where: {
          sessionId_requestId: {
            sessionId: session.id,
            requestId: input.requestId,
          },
        },
      })
      if (existing) return res.json(await view(session))
      const history = turns(session)
      const turn = history.at(-1)
      if (!turn) fail(409, 'Ask about your lesson first.')
      const activity = turn.reply.activity
      const atActivity = session.step === turn.reply.blocks.length && !!activity
      let step = session.step
      if (input.action === 'BACK') {
        if (step === 0) fail(409, 'You are at the first step.')
        step--
      } else if (input.action === 'SAVE') {
        if (
          !atActivity ||
          turn.continued ||
          (turn.submissions.length && !turn.retrying)
        )
          fail(409, 'This activity is not open for changes.')
        try {
          validateActivityState(activity!, input.answer ?? {})
        } catch (error) {
          fail(
            400,
            error instanceof Error ? error.message : 'Invalid activity state',
          )
        }
        turn.activityState = input.answer ?? {}
      } else if (input.action === 'CHECK') {
        if (!atActivity || turn.continued)
          fail(409, 'This activity is not open for answers.')
        if (
          turn.submissions.length >= 5 ||
          (turn.submissions.length &&
            turn.submissions.at(-1)?.correct !== false)
        )
          fail(409, 'Continue to the next step.')
        const answer = input.answer ?? turn.activityState ?? {}
        let correct: boolean | null
        try {
          correct = gradeActivity(activity!, answer, input.choiceId)
        } catch (error) {
          fail(400, error instanceof Error ? error.message : 'Invalid answer')
        }
        turn.activityState = answer
        turn.submissions.push({
          requestId: input.requestId,
          choiceId: input.choiceId ?? '',
          correct,
          answer,
          hintUsed: turn.hintsUsed,
        })
        turn.retrying = false
      } else if (input.action === 'HINT') {
        if (!atActivity || turn.continued) fail(409, 'Open an activity first.')
        turn.hintsUsed = true
      } else if (input.action === 'RETRY') {
        if (
          !atActivity ||
          turn.continued ||
          !turn.submissions.length ||
          turn.submissions.at(-1)?.correct !== false ||
          turn.submissions.length >= 5
        )
          fail(409, 'This activity cannot be retried now.')
        // Keep attempts for educational context; the client clears only its selection.
        turn.retrying = true
        turn.retriesUsed = (turn.retriesUsed ?? 0) + 1
      } else {
        if (
          step < turn.reply.blocks.length - 1 ||
          (step === turn.reply.blocks.length - 1 && activity)
        )
          step++
        else if (atActivity && !turn.submissions.length)
          fail(409, 'Check an answer before continuing.')
        else {
          turn.continued = true
          step = turn.reply.blocks.length + (activity ? 1 : 0)
        }
      }
      turn.lastActivityAt = new Date().toISOString()
      await assignmentAccess(res, session.assignmentId)
      const updated = await db.$transaction(async (tx) => {
        const changed = await tx.tutorSession.updateMany({
          where: { id: session.id, revision: input.revision, busyUntil: null },
          data: { turns: json(history), step, revision: { increment: 1 } },
        })
        if (!changed.count)
          fail(409, 'Your session changed. Refresh before submitting again.')
        await tx.tutorRequest.create({
          data: {
            sessionId: session.id,
            requestId: input.requestId,
            status: 'SUCCEEDED',
          },
        })
        return tx.tutorSession.findUniqueOrThrow({ where: { id: session.id } })
      })
      res.json(await view(updated))
    },
  }
}
