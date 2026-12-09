import { expect, it } from 'vitest'
import type { TutorSession } from '@prisma/client'
import { sessionProgress } from '../model/learning-progress.js'
import { fixtureReply } from './tutor-fixture.js'
const fixturePrompt =
  'BEGIN UNTRUSTED LESSON JSON\n{"evidence":[{"id":"evidence"}]}\nEND UNTRUSTED LESSON JSON\nPupil question (untrusted JSON): "fraction"'

it('keeps legacy hint timing/retry counts unavailable and separates first and eventual results', () => {
  const reply = fixtureReply(fixturePrompt)
  const session = {
    expiresAt: new Date('2100-01-01'),
    turns: [
      {
        reply,
        hintsUsed: true,
        continued: true,
        submissions: [{ correct: false }, { correct: true }],
      },
    ],
  } as unknown as TutorSession
  expect(sessionProgress(session).metrics).toMatchObject({
    attempted: 1,
    firstCorrect: 0,
    firstIncorrect: 1,
    eventualCorrect: 1,
    afterRetryCorrect: 1,
    withHintCorrect: 0,
    hintOutcomeUnknown: 1,
    retries: null,
  })
  expect(sessionProgress(session).lastActivityAt).toBeNull()
  expect(sessionProgress({ ...session, expiresAt: new Date(0) })).toMatchObject(
    { state: 'EXPIRED', metrics: null },
  )
})

it('does not count a hint requested after a correct answer as assistance on that answer', () => {
  const session = {
    expiresAt: new Date('2100-01-01'),
    turns: [
      {
        reply: fixtureReply(fixturePrompt),
        hintsUsed: true,
        retriesUsed: 0,
        continued: false,
        lastActivityAt: '2026-12-08T10:00:00.000Z',
        submissions: [{ correct: true, hintUsed: false }],
      },
    ],
  } as unknown as TutorSession
  expect(sessionProgress(session)).toMatchObject({
    lastActivityAt: '2026-12-08T10:00:00.000Z',
    metrics: {
      firstCorrect: 1,
      eventualCorrect: 1,
      withHintCorrect: 0,
      hintedActivities: 1,
      questionsCompleted: 0,
      retries: 0,
    },
  })
})
