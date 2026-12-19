import { describe, it, expect } from 'vitest'
import {
  gradeActivity,
  activityAnswerSchema,
  validateActivityState,
} from '../intelligence/activity-grading.js'
import {
  publicReply,
  tutorReplySchema,
  validateTutorReply,
  validateInteractiveActivity,
} from '../intelligence/tutor-contracts.js'
import {
  activityFixture,
  activityTypes,
  correctAnswers,
} from './activities-fixture.js'
import { sessionProgress } from '../model/learning-progress.js'
import type { TutorSession } from '@prisma/client'

describe('Phase 4B deterministic activity contracts', () => {
  it.each(activityTypes)('validates, redacts and grades %s', (type) => {
    const activity = activityFixture(type)
    expect(() => validateInteractiveActivity(activity)).not.toThrow()
    const reply = tutorReplySchema.parse({
      blocks: [
        {
          type: 'text',
          title: 'Try',
          text: 'Use your lesson.',
          origin: 'EXTRA',
          sourceIds: [],
        },
      ],
      activity,
      safety: 'OK',
    })
    validateTutorReply(reply, [], [])
    expect(JSON.stringify(publicReply(reply))).not.toMatch(
      /"(solution|solutionIds|targetNumerator|expectedGroups|answers|hint|correctChoiceId)":/,
    )
    expect(gradeActivity(activity, correctAnswers[type])).toBe(
      ['DRAW', 'REGION'].includes(type) ? null : true,
    )
    expect(() => gradeActivity(activity, {})).toThrow()
  })
  it('rejects duplicate IDs, unsolvable maps and invalid totals', () => {
    const match = activityFixture('MATCH')
    if (match.type !== 'MATCH') throw new Error('Fixture mismatch')
    match.solution[1].itemId = match.solution[0].itemId
    expect(() => validateInteractiveActivity(match)).toThrow(/mapping/)
    const grouping = activityFixture('COUNT_GROUP')
    if (grouping.type !== 'COUNT_GROUP') throw new Error('Fixture mismatch')
    grouping.expectedGroups = 4
    expect(() => validateInteractiveActivity(grouping)).toThrow(/total/)
    const fraction = activityFixture('FRACTION_BUILD')
    if (fraction.type !== 'FRACTION_BUILD') throw new Error('Fixture mismatch')
    fraction.targetNumerator = 7
    expect(() => validateInteractiveActivity(fraction)).toThrow(/fraction/)
  })
  it('rejects forged answers and bounds drawing/state payloads', () => {
    expect(() =>
      validateActivityState(activityFixture('FRACTION_BUILD'), {
        numerator: 10,
      }),
    ).toThrow()
    expect(() =>
      validateActivityState(activityFixture('ORDER'), {
        order: ['unknown', 'a'],
      }),
    ).toThrow()
    expect(() =>
      validateActivityState(activityFixture('BLANK'), { numerator: 1 }),
    ).toThrow()
    expect(() =>
      gradeActivity(activityFixture('MATCH'), {
        placements: [
          { itemId: 'a', targetId: 'x' },
          { itemId: 'a', targetId: 'y' },
        ],
      }),
    ).toThrow()
    expect(gradeActivity(activityFixture('ORDER'), { order: ['a', 'b'] })).toBe(
      false,
    )
    expect(
      gradeActivity(activityFixture('BLANK'), {
        blanks: [{ id: 'a', value: '  ROOTS  ' }],
      }),
    ).toBe(true)
    expect(() => activityAnswerSchema.parse({ correct: true })).toThrow()
    expect(() =>
      activityAnswerSchema.parse({ strokes: [[{ x: -1, y: 2 }]] }),
    ).toThrow()
  })
  it('keeps drawing and exploration out of correctness metrics', () => {
    const turns = ['DRAW', 'REGION'].map((type) => ({
      reply: { activity: activityFixture(type as 'DRAW' | 'REGION') },
      submissions: [{ correct: null }],
      continued: true,
      hintsUsed: false,
      retriesUsed: 0,
    }))
    const progress = sessionProgress({
      turns,
      expiresAt: new Date(Date.now() + 100000),
    } as unknown as TutorSession)
    expect(progress.metrics).toMatchObject({
      attempted: 0,
      firstCorrect: 0,
      explorationsCompleted: 2,
    })
  })
})
