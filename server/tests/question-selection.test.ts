import { expect, it } from 'vitest'
import {
  emptyContent,
  questionTypes,
  settingsSchema,
  validateQuestionSelection,
  type Question,
} from '../intelligence/contracts.js'

const question = (type: Question['type']): Question => ({
  id: type,
  type,
  difficulty: 'MEDIUM',
  question: 'Example question',
  options: [],
  expectedAnswer: 'Example answer',
  alternatives: [],
  explanation: 'Based on the lesson',
  markingCriteria: ['Correct answer'],
  objective: 'Understand the lesson',
  sourceIds: ['source'],
})

it.each(questionTypes)(
  'requires the selected %s type and excludes unchecked types',
  (type) => {
    const settings = settingsSchema.parse({ quantity: 1, types: [type] })
    expect(() =>
      validateQuestionSelection(
        { ...emptyContent, questions: [question(type)] },
        settings,
      ),
    ).not.toThrow()
    const other = questionTypes.find((candidate) => candidate !== type)!
    expect(() =>
      validateQuestionSelection(
        { ...emptyContent, questions: [question(other)] },
        settings,
      ),
    ).toThrow()
  },
)

it('requires every checked type and the exact requested count', () => {
  const settings = settingsSchema.parse({
    quantity: 2,
    types: ['TRUE_FALSE', 'SHORT_ANSWER'],
  })
  expect(() =>
    validateQuestionSelection(
      {
        ...emptyContent,
        questions: [
          question('SHORT_ANSWER'),
          { ...question('SHORT_ANSWER'), id: 'second' },
        ],
      },
      settings,
    ),
  ).toThrow(/left out/)
  expect(() =>
    validateQuestionSelection(
      { ...emptyContent, questions: [question('TRUE_FALSE')] },
      settings,
    ),
  ).toThrow(/number/)
  expect(() =>
    validateQuestionSelection(
      {
        ...emptyContent,
        questions: [question('TRUE_FALSE'), question('SHORT_ANSWER')],
      },
      settings,
    ),
  ).not.toThrow()
})
