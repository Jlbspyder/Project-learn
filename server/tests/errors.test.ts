import { expect, it } from 'vitest'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import {
  databaseFailure,
  startupMessage,
  validationMessage,
} from '../src/errors.js'

it('turns schema failures into instructions without field codes or parser jargon', () => {
  const result = z
    .object({
      gradeBand: z.string().min(1),
      email: z.email(),
      password: z.string().min(8),
      title: z.string().max(120),
      reviewed: z.literal(true),
    })
    .safeParse({
      gradeBand: '',
      email: 'incomplete',
      password: 'tiny',
      title: 'x'.repeat(121),
      reviewed: false,
    })
  expect(result.success).toBe(false)
  if (result.success) return
  const messages = result.error.issues.map(validationMessage).join(' ')
  expect(messages).toContain('class level, such as Primary 2')
  expect(messages).toContain('complete email address')
  expect(messages).toContain('at least 8 characters')
  expect(messages).toContain('at most 120 characters')
  expect(messages).toContain('tick the review confirmation')
  expect(messages).not.toMatch(
    /gradeBand|too_small|expected string|Invalid input/,
  )
})

it('explains database startup failures without leaking credentials or database internals', () => {
  const failure = new Prisma.PrismaClientInitializationError(
    'mongodb://private-user:secret@private-host/learn',
    '6.19.0',
    'P1001',
  )
  expect(databaseFailure(failure)).toMatchObject({
    code: 'P1001',
    message: expect.stringMatching(/database.*person who manages Learn/),
  })
  expect(startupMessage(failure)).toContain('npm.cmd run db:local')
  expect(startupMessage(failure, false)).not.toContain('npm.cmd')
  expect(JSON.stringify(databaseFailure(failure))).not.toMatch(
    /private-user|secret|private-host/,
  )
  expect(startupMessage({ code: 'EADDRINUSE' })).toContain(
    'Stop the older Learn API process',
  )
  expect(databaseFailure(new Error('ordinary application error'))).toBeNull()
})
