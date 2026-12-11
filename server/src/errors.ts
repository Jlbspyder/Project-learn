import { Prisma } from '@prisma/client'
import type { z } from 'zod'

const labels: Record<string, string> = {
  gradeBand: 'class level',
  classroomId: 'classroom',
  subjectId: 'subject',
  displayName: 'name',
  email: 'email address',
  password: 'password',
  title: 'lesson title',
  notes: 'teaching text',
  name: 'name',
  description: 'description',
  designation: 'designation',
  teachingSubjects: 'teaching subjects',
  objectives: 'learning objectives',
  topics: 'topics',
  lessonIds: 'linked lessons',
  quantity: 'number of questions',
  types: 'question types',
  reviewed: 'review confirmation',
  reviewedSources: 'source review confirmation',
  acknowledgeWarnings: 'warning confirmation',
  code: 'invitation code',
}
export function validationMessage(issue: z.core.$ZodIssue) {
  const parts = issue.path.filter((p): p is string => typeof p === 'string')
  const key = parts.find((p) => p in labels) ?? parts.at(-1) ?? ''
  const label = labels[key] ?? 'highlighted field'
  if (issue.code === 'custom') return issue.message
  if (key === 'revision')
    return 'This page is out of date. Copy any unsaved edits, refresh the page, then try again.'
  if (
    [
      'reviewed',
      'reviewedSources',
      'acknowledgeWarnings',
      'demoAcknowledged',
    ].includes(key)
  )
    return `Read and tick the ${labels[key] ?? 'required confirmation'} before continuing.`
  if (issue.code === 'too_big')
    return `Use at most ${issue.maximum} ${issue.origin === 'string' ? 'characters in the' : 'items for the'} ${label}, then try again.`
  if (
    issue.code === 'too_small' &&
    issue.origin === 'string' &&
    Number(issue.minimum) > 1
  )
    return `Enter at least ${issue.minimum} characters for the ${label}.`
  if (key === 'gradeBand')
    return 'Choose or enter a class level, such as Primary 2, then try again.'
  if (key === 'email')
    return 'Enter a complete email address, such as name@example.com, then try again.'
  if (/Id$/.test(key) || key === 'id')
    return `Choose the ${label === 'highlighted field' ? 'item' : label} again from this page. If you followed a link, go back and open it from your dashboard.`
  if (issue.code === 'too_small') return `Enter the ${label} before continuing.`
  if (
    issue.code === 'invalid_type' ||
    issue.code === 'invalid_value' ||
    issue.code === 'invalid_format'
  )
    return `Check the ${label} and enter or choose a valid value before continuing.`
  return 'Check the highlighted information and correct it before continuing.'
}

export function databaseFailure(
  error: unknown,
): { code: string; message: string } | null {
  const database =
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientKnownRequestError ||
    error instanceof Prisma.PrismaClientUnknownRequestError
  if (!database) return null
  const code =
    'code' in error && typeof error.code === 'string'
      ? error.code
      : 'errorCode' in error && typeof error.errorCode === 'string'
        ? error.errorCode
        : ''
  if (
    [
      'P1000',
      'P1001',
      'P1002',
      'P1003',
      'P1008',
      'P1010',
      'P1011',
      'P1013',
      'P1017',
      'P2021',
      'P2022',
      'P2024',
      'P2031',
    ].includes(code) ||
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientUnknownRequestError
  )
    return {
      code: code || 'DATABASE_UNAVAILABLE',
      message:
        'Learn cannot reach its database or the database setup needs attention. Please try again shortly. If this continues, ask the person who manages Learn to check the database connection and setup.',
    }
  if (code === 'P2010')
    return {
      code,
      message:
        'Learn could not read or save this information in its database. Keep any unsaved work and try again shortly. If this continues, ask the person who manages Learn to check the database.',
    }
  return null
}

export function startupMessage(error: unknown, development = true) {
  if (databaseFailure(error))
    return development
      ? 'Learn API could not start because its database is unavailable or not configured correctly. For local development, start MongoDB with npm.cmd run db:local in another terminal, check that DATABASE_URL points to that local database, then restart npm.cmd run dev. Do not reset the database.'
      : 'Learn API could not start because its database is unavailable or not configured correctly. Check DATABASE_URL, database availability and network access, then restart the API. Do not reset the database.'
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === 'EADDRINUSE'
  )
    return 'Learn API could not start because its port is already in use. Stop the older Learn API process, or choose another PORT and update the frontend API_TARGET to match, then restart.'
  return 'Learn API could not start. Check the server configuration and installed dependencies, then restart. No lesson should be submitted until the terminal shows Learn API ready.'
}
