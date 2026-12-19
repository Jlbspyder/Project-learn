import { createAuthController } from '../controller/auth.js'
import { createDashboardController } from '../controller/dashboard.js'
import { createAvatarController } from '../controller/avatar.js'
import type { AvatarGenerator } from '../intelligence/avatar.js'
import { createSyllabusController } from '../controller/syllabus.js'
import { createSubjectController } from '../controller/subject.js'
import { createClassroomController } from '../controller/classroom.js'
import { createEnrollmentController } from '../controller/enrollment.js'
import { createInvitationController } from '../controller/invitation.js'
import { hash, HttpError } from './http.js'
import { databaseFailure, validationMessage } from './errors.js'
import express, {
  type Request,
  type Response,
  type NextFunction,
} from 'express'
import cookieParser from 'cookie-parser'
import { rateLimit } from 'express-rate-limit'
import { timingSafeEqual } from 'node:crypto'
import { resolve } from 'node:path'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { db } from '../model/db.js'
import { createLessonController } from '../controller/lesson.js'
import { streamAsset, getAsset, readAssetText } from '../controller/asset.js'
import { maxUploadBytes } from './storage.js'
import { createProcessingController } from '../controller/processing.js'
import { createTutorController } from '../controller/tutor.js'
import { createWorkflowController } from '../controller/workflow.js'
import { teacherProgress } from '../controller/teacher-progress.js'
import { assertLiveAccess } from '../intelligence/access.js'
import type { IntelligenceProvider } from '../intelligence/provider.js'

export function createApp(
  options: {
    tutorProvider?: IntelligenceProvider
    avatarGenerator?: AvatarGenerator
    requestLimit?: number
  } = {},
) {
  const app = express()
  const production = process.env.NODE_ENV === 'production'
  if (production && (options.tutorProvider || options.avatarGenerator))
    throw new Error('Test AI providers cannot be used in production')
  const origin = process.env.APP_ORIGIN ?? 'http://localhost:5173'
  if (production && !origin.startsWith('https://'))
    throw new Error('Production APP_ORIGIN must use HTTPS')
  const cookieName = production ? '__Host-learn_session' : 'learn_session'
  const cookieOptions = {
    httpOnly: true,
    secure: production,
    sameSite: 'lax' as const,
    path: '/',
  }
  const authController = createAuthController(cookieName, cookieOptions)
  const dashboardController = createDashboardController()
  const subjectController = createSubjectController()
  const classroomController = createClassroomController()
  const enrollmentController = createEnrollmentController()
  const invitationController = createInvitationController()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
    })
    next()
  })
  app.use(express.json({ limit: '128kb' }), cookieParser())
  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: options.requestLimit ?? 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: { message: 'Too many requests. Try again shortly.' } },
    }),
  )
  // Same-origin mutations, including login, prevent login CSRF. Authenticated
  // mutations also require the session-bound CSRF token returned by /auth/me.
  app.use('/api', (req, _res, next) => {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.get('origin') !== origin
    )
      return next(new HttpError(403, 'Invalid request origin'))
    next()
  })
  const authLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 30,
    skipSuccessfulRequests: true,
    message: {
      error: { message: 'Too many authentication attempts. Try later.' },
    },
  })

  app.post('/api/auth/register', authLimit, authController.register)
  app.post('/api/auth/login', authLimit, authController.login)
  app.post(
    '/api/auth/guest',
    rateLimit({
      windowMs: 15 * 60_000,
      limit: 20,
      message: {
        error: {
          message: 'Please wait before opening another guest workspace.',
        },
      },
    }),
    authController.guest,
  )
  app.use('/api', async (req, res, next) => {
    const raw = req.cookies[cookieName]
    if (typeof raw !== 'string')
      return next(new HttpError(401, 'Please sign in'))
    const session = await db.session.findUnique({
      where: { tokenHash: hash(raw) },
      include: { user: true },
    })
    if (
      !session ||
      session.expiresAt <= new Date() ||
      session.user.status !== 'ACTIVE'
    )
      return next(new HttpError(401, 'Session expired. Please sign in'))
    res.locals.auth = {
      user: session.user,
      sessionId: session.id,
      csrfToken: session.csrfToken,
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const supplied = req.get('x-csrf-token') ?? ''
      if (
        !/^[a-f\d]{64}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(session.csrfToken))
      )
        return next(new HttpError(403, 'Invalid CSRF token'))
    }
    next()
  })
  app.get('/api/auth/me', authController.me)
  app.get('/api/ai/access', async (_req, res) => {
    try {
      await assertLiveAccess(res.locals.auth.user.id)
      res.json({
        allowed: true,
        message: 'Live AI is available, subject to server allowances.',
      })
    } catch {
      res.json({
        allowed: false,
        message: 'Open an active workspace to use live AI.',
      })
    }
  })
  app.post('/api/auth/logout', authController.logout)
  app.get('/api/dashboard', dashboardController.dashboard)
  app.patch('/api/profile', dashboardController.profile)
  const avatars = createAvatarController(options.avatarGenerator)
  app.get('/api/profile/avatar', avatars.get)
  app.post(
    '/api/profile/avatar/photo',
    express.raw({ type: () => true, limit: '5mb' }),
    avatars.upload,
  )
  app.post('/api/profile/avatar/generate', avatars.generate)
  app.patch('/api/profile/avatar', avatars.select)
  app.delete('/api/profile/avatar', avatars.remove)
  app.get('/api/profile/avatar/:variant', avatars.source)
  app.get('/api/teachers/:id/avatar', avatars.selected)
  const syllabus = createSyllabusController()
  app.get('/api/syllabuses', syllabus.list)
  app.post('/api/syllabuses', syllabus.create)
  app.patch('/api/syllabuses/:id', syllabus.update)
  app.delete('/api/syllabuses/:id', syllabus.remove)
  app.get('/api/subjects', subjectController.listSubjects)
  app.post('/api/subjects', subjectController.createSubject)
  app.get('/api/subjects/:id', subjectController.getSubject)
  app.patch('/api/subjects/:id', subjectController.updateSubject)
  app.get('/api/classrooms', classroomController.listClassrooms)
  app.post('/api/classrooms', classroomController.createClassroom)
  app.get('/api/classrooms/:id', classroomController.getClassroom)
  app.get('/api/classrooms/:id/progress', teacherProgress)
  app.patch('/api/classrooms/:id', classroomController.updateClassroom)
  app.get(
    '/api/classrooms/:id/enrollments',
    enrollmentController.listEnrollments,
  )
  app.delete(
    '/api/classrooms/:id/enrollments/:pupilId',
    enrollmentController.removeEnrollment,
  )
  app.get(
    '/api/classrooms/:id/invitations',
    invitationController.listInvitations,
  )
  app.post(
    '/api/classrooms/:id/invitations',
    invitationController.createInvitation,
  )
  app.delete(
    '/api/classrooms/:id/invitations/:invitationId',
    invitationController.revokeInvitation,
  )
  app.post('/api/enrollments', enrollmentController.joinClassroom)
  app.post(
    '/api/classrooms/:id/enrollments',
    rateLimit({
      windowMs: 60000,
      limit: 10,
      message: {
        error: { message: 'Please wait a moment before adding another pupil.' },
      },
    }),
    enrollmentController.addEnrollment,
  )
  const lessons = createLessonController()
  const processing = createProcessingController()
  const workflow = createWorkflowController()
  const liveAI = async (_req: Request, res: Response, next: NextFunction) => {
    await assertLiveAccess(res.locals.auth.user.id)
    next()
  }
  app.post(
    '/api/lessons/:id/workflow/prepare',
    (req, res, next) =>
      req.body?.writtenOnly === true ? next() : liveAI(req, res, next),
    workflow.prepare,
  )
  app.post('/api/lessons/:id/workflow/generate', liveAI, workflow.generate)
  app.post('/api/lessons/:id/workflow/publish', workflow.publish)
  app.get('/api/lessons/:id/processing', processing.workspace)
  app.post('/api/lessons/:id/processing', liveAI, processing.prepare)
  app.post('/api/jobs/:jobId/retry', liveAI, processing.retry)
  app.put('/api/knowledge/:knowledgeId/sources', processing.corrections)
  app.post('/api/knowledge/:knowledgeId/generate', liveAI, processing.generate)
  app.put('/api/knowledge/:knowledgeId/content', processing.editContent)
  app.post('/api/knowledge/:knowledgeId/approve', processing.approve)
  app.post('/api/knowledge/:knowledgeId/revise', processing.revise)
  app.get('/api/lessons', lessons.list)
  app.post('/api/lessons', lessons.create)
  app.get('/api/lessons/:id', lessons.get)
  app.delete('/api/lessons/:id', lessons.remove)
  app.patch('/api/lessons/:id', lessons.update)
  app.post(
    '/api/lessons/:id/assets',
    express.raw({ type: () => true, limit: maxUploadBytes() }),
    lessons.upload,
  )
  app.delete('/api/lessons/:id/assets/:assetId', lessons.detach)
  app.post('/api/lessons/:id/publish', lessons.publish)
  app.post('/api/lessons/:id/assign', lessons.assign)
  app.get('/api/assignments', lessons.assignments)
  app.get('/api/assignments/:id', lessons.assignment)
  const tutor = createTutorController(options.tutorProvider)
  const tutorLimit = rateLimit({
    windowMs: 60000,
    limit: options.requestLimit ?? 12,
    message: {
      error: { message: 'Let’s take a moment. Try another question shortly.' },
    },
  })
  app.post('/api/assignments/:id/tutor', tutor.open)
  app.get('/api/tutor/:sessionId', tutor.get)
  app.post('/api/tutor/:sessionId/ask', liveAI, tutorLimit, tutor.ask)
  app.post('/api/tutor/:sessionId/interact', tutor.interact)
  app.put('/api/assignments/:id/progress', lessons.progress)
  app.get('/api/assets/:id/content', streamAsset)
  app.get('/api/assets/:id', getAsset)
  app.get('/api/assets/:id/text', readAssetText)
  app.use('/api', (_req, _res, next) =>
    next(new HttpError(404, 'Endpoint not found')),
  )
  if (production) {
    const frontend = resolve('data/build-client')
    app.use(express.static(frontend))
    app.get('/{*path}', (req, res, next) => {
      // Missing bundles and other files must remain 404s, not return HTML.
      if (req.path.startsWith('/assets/') || !req.accepts('html')) return next()
      res.sendFile(resolve(frontend, 'index.html'))
    })
  }
  app.use(
    (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      void _next // Express identifies error handlers by all four parameters.
      if (error instanceof z.ZodError)
        return res.status(400).json({
          error: {
            message:
              'Check the highlighted information and correct it before continuing.',
            details: error.issues.map((i) => ({
              field: i.path.join('.'),
              message: validationMessage(i),
            })),
          },
        })
      if (error instanceof HttpError)
        return res
          .status(error.status)
          .json({ error: { message: error.message } })
      const database = databaseFailure(error)
      if (database) {
        console.error('Database unavailable', database.code)
        return res.status(503).json({ error: { message: database.message } })
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      )
        return res.status(409).json({
          error: {
            message:
              error.code === 'P2002'
                ? 'An item with these details already exists. Choose the existing item, or use a different name and try again.'
                : 'Someone else changed this item while you were saving. Copy any unsaved edits, refresh to see the latest version, then try again.',
          },
        })
      if (error instanceof SyntaxError)
        return res.status(400).json({
          error: {
            message:
              'Learn could not read the information sent by this page. Copy any unsaved text, refresh the page and try again.',
          },
        })
      if (
        typeof error === 'object' &&
        error &&
        'status' in error &&
        error.status === 413
      )
        return res.status(413).json({
          error: {
            message:
              'This file or text is too large. Choose a smaller file or shorten the text, then try again.',
          },
        })
      console.error(
        'Request failed',
        error instanceof Error ? error.name : 'Unknown error',
      )
      res.status(500).json({
        error: {
          message:
            'Learn could not complete this action because of a server problem. Keep any unsaved work and try again shortly. If it continues, tell the person who manages Learn what you were doing.',
        },
      })
    },
  )
  return app
}
