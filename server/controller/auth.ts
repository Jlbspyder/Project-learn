import {
  hash,
  token,
  publicUser,
  text,
  credentials,
  fail,
  auth,
} from '../src/http.js'
import { type Request, type Response, type CookieOptions } from 'express'
import bcrypt from 'bcryptjs'
import { Prisma, type User } from '@prisma/client'
import { z } from 'zod'
import { db } from '../model/db.js'

export function createAuthController(
  cookieName: string,
  cookieOptions: CookieOptions,
) {
  async function startSession(res: Response, user: User) {
    const raw = token()
    const csrfToken = token()
    const expiresAt = new Date(Date.now() + 7 * 86400_000)
    await db.session.create({
      data: { userId: user.id, tokenHash: hash(raw), csrfToken, expiresAt },
    })
    res.cookie(cookieName, raw, { ...cookieOptions, expires: expiresAt })
    return { user: publicUser(user), csrfToken }
  }
  const register = async (req: Request, res: Response) => {
    const input = credentials
      .extend({
        displayName: text,
        role: z.enum(['TEACHER', 'PUPIL']),
        demoAcknowledged: z.literal(true),
      })
      .parse(req.body)
    if (
      input.role === 'PUPIL' &&
      process.env.ALLOW_DEMO_PUPIL_REGISTRATION !== 'true'
    )
      fail(403, 'Pupil self-registration is disabled')
    if (Buffer.byteLength(input.password, 'utf8') > 72)
      fail(400, 'Password must be at most 72 UTF-8 bytes')
    const current =
      typeof req.cookies[cookieName] === 'string'
        ? await db.session.findUnique({
            where: { tokenHash: hash(req.cookies[cookieName]) },
            include: { user: true },
          })
        : null
    if (
      current?.user.isGuest &&
      current.expiresAt > new Date() &&
      req.get('x-csrf-token') !== current.csrfToken
    )
      fail(403, 'Invalid CSRF token')
    const data = {
      email: input.email,
      displayName: input.displayName,
      role: input.role,
      passwordHash: await bcrypt.hash(input.password, 12),
      isGuest: false,
    }
    const user = await (
      current?.user.isGuest && current.expiresAt > new Date()
        ? db.user.update({ where: { id: current.userId }, data })
        : db.user.create({ data })
    ).catch((error: unknown) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        fail(
          409,
          'An account with this email already exists. Sign in with its existing password, or use a different email to create a new account.',
        )
      throw error
    })
    if (current?.user.isGuest && current.expiresAt > new Date())
      await db.session.deleteMany({ where: { userId: user.id } })
    res.status(201).json(await startSession(res, user))
  }

  const login = async (req: Request, res: Response) => {
    const input = credentials.parse(req.body)
    const user = await db.user.findUnique({ where: { email: input.email } })
    // A valid fixed hash keeps unknown-user password work comparable.
    const valid = await bcrypt.compare(
      input.password,
      user?.passwordHash ??
        '$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW',
    )
    if (!user || !valid || user.status !== 'ACTIVE')
      fail(401, 'Invalid email or password')
    // Rotate the current browser session on login.
    if (req.cookies[cookieName])
      await db.session.deleteMany({
        where: { tokenHash: hash(req.cookies[cookieName]) },
      })
    res.json(await startSession(res, user))
  }

  const me = (_req: Request, res: Response) =>
    res.json({
      user: publicUser(auth(res).user),
      csrfToken: auth(res).csrfToken,
    })

  const logout = async (_req: Request, res: Response) => {
    await db.session.delete({ where: { id: auth(res).sessionId } })
    res.clearCookie(cookieName, cookieOptions).status(204).end()
  }

  const guest = async (req: Request, res: Response) => {
    const { role } = z
      .object({ role: z.enum(['TEACHER', 'PUPIL']).default('TEACHER') })
      .parse(req.body ?? {})
    const current =
      typeof req.cookies[cookieName] === 'string'
        ? await db.session.findUnique({
            where: { tokenHash: hash(req.cookies[cookieName]) },
            include: { user: true },
          })
        : null
    if (
      current &&
      current.expiresAt > new Date() &&
      current.user.status === 'ACTIVE'
    ) {
      if (current.user.isGuest && current.user.role !== role) {
        if (req.get('x-csrf-token') !== current.csrfToken)
          fail(403, 'Invalid CSRF token')
        current.user = await db.user.update({
          where: { id: current.userId },
          data: { role },
        })
      }
      return res.json({
        user: publicUser(current.user),
        csrfToken: current.csrfToken,
      })
    }
    const user = await db.user.create({
      data: {
        email: `guest-${token()}@guest.learn.invalid`,
        displayName: 'Guest',
        role,
        passwordHash: await bcrypt.hash(token(), 12),
        isGuest: true,
      },
    })
    res.status(201).json(await startSession(res, user))
  }
  return { register, login, me, logout, guest }
}
