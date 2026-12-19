import { z } from 'zod'
import { isChoiceActivity, type TutorReply } from './tutor-contracts.js'

const key = z.string().max(30)
export const activityAnswerSchema = z
  .object({
    placements: z
      .array(z.object({ itemId: key, targetId: key }))
      .max(8)
      .optional(),
    order: z.array(key).max(8).optional(),
    blanks: z
      .array(z.object({ id: key, value: z.string().max(100) }))
      .max(5)
      .optional(),
    numerator: z.number().int().min(0).max(12).optional(),
    count: z.number().int().min(0).max(20).optional(),
    visited: z.array(key).max(8).optional(),
    strokes: z
      .array(
        z
          .array(
            z.object({
              x: z.number().min(0).max(100),
              y: z.number().min(0).max(100),
            }),
          )
          .min(1)
          .max(150),
      )
      .max(40)
      .optional(),
  })
  .strict()
export type ActivityAnswer = z.infer<typeof activityAnswerSchema>
export function validateActivityState(
  activity: NonNullable<TutorReply['activity']>,
  answer: ActivityAnswer,
) {
  const fields: Record<string, string> = {
    MATCH: 'placements',
    SORT: 'placements',
    LABEL: 'placements',
    ORDER: 'order',
    BLANK: 'blanks',
    FRACTION_BUILD: 'numerator',
    COUNT_GROUP: 'count',
    REGION: 'visited',
    DRAW: 'strokes',
  }
  if (Object.keys(answer).some((key) => key !== fields[activity.type]))
    throw new Error('Unexpected activity state')
  const unique = (ids: string[]) => new Set(ids).size === ids.length
  if (
    'targets' in activity &&
    answer.placements &&
    (!unique(answer.placements.map((v) => v.itemId)) ||
      answer.placements.some(
        (v) =>
          !activity.items.some((i) => i.id === v.itemId) ||
          !activity.targets.some((t) => t.id === v.targetId),
      ))
  )
    throw new Error('Invalid saved placement')
  if (
    activity.type === 'ORDER' &&
    answer.order &&
    (answer.order.length !== activity.items.length ||
      !unique(answer.order) ||
      answer.order.some((id) => !activity.items.some((i) => i.id === id)))
  )
    throw new Error('Invalid saved order')
  if (
    activity.type === 'BLANK' &&
    answer.blanks &&
    (!unique(answer.blanks.map((b) => b.id)) ||
      answer.blanks.some((b) => !activity.items.some((i) => i.id === b.id)))
  )
    throw new Error('Invalid saved blank')
  if (
    activity.type === 'FRACTION_BUILD' &&
    (answer.numerator ?? 0) > activity.denominator
  )
    throw new Error('Invalid saved fraction')
  if (
    activity.type === 'REGION' &&
    answer.visited &&
    (!unique(answer.visited) ||
      answer.visited.some((id) => !activity.regions.some((r) => r.id === id)))
  )
    throw new Error('Invalid saved region')
}
export function gradeActivity(
  activity: NonNullable<TutorReply['activity']>,
  answer: ActivityAnswer,
  choiceId?: string,
): boolean | null {
  validateActivityState(activity, answer)
  if (isChoiceActivity(activity)) {
    if (!activity.choices.some((c) => c.id === choiceId))
      throw new Error('Choose an available answer')
    return choiceId === activity.correctChoiceId
  }
  const unique = (ids: string[]) => new Set(ids).size === ids.length
  switch (activity.type) {
    case 'MATCH':
    case 'SORT':
    case 'LABEL': {
      const values = answer.placements
      if (
        !values ||
        values.length !== activity.items.length ||
        !unique(values.map((v) => v.itemId)) ||
        values.some(
          (v) =>
            !activity.items.some((i) => i.id === v.itemId) ||
            !activity.targets.some((t) => t.id === v.targetId),
        )
      )
        throw new Error('Complete each item with an available target')
      return activity.solution.every((s) =>
        values.some((v) => v.itemId === s.itemId && v.targetId === s.targetId),
      )
    }
    case 'ORDER': {
      const values = answer.order
      if (
        !values ||
        values.length !== activity.items.length ||
        !unique(values) ||
        values.some((id) => !activity.items.some((i) => i.id === id))
      )
        throw new Error('Order every item once')
      return activity.solutionIds.every((id, index) => id === values[index])
    }
    case 'BLANK': {
      const values = answer.blanks
      if (
        !values ||
        values.length !== activity.items.length ||
        !unique(values.map((v) => v.id)) ||
        values.some((v) => !activity.items.some((i) => i.id === v.id))
      )
        throw new Error('Complete each blank')
      const normalize = (s: string) =>
        s.normalize('NFKC').trim().toLocaleLowerCase('en').replace(/\s+/g, ' ')
      return activity.items.every((i) =>
        i.answers.some(
          (a) =>
            normalize(a) ===
            normalize(values.find((v) => v.id === i.id)!.value),
        ),
      )
    }
    case 'FRACTION_BUILD':
      if (
        answer.numerator === undefined ||
        answer.numerator > activity.denominator
      )
        throw new Error('Select a valid number of equal parts')
      return answer.numerator === activity.targetNumerator
    case 'COUNT_GROUP':
      if (answer.count === undefined) throw new Error('Count the groups first')
      return answer.count === activity.expectedGroups
    case 'REGION':
      if (
        !answer.visited ||
        !unique(answer.visited) ||
        activity.regions.some((r) => !answer.visited!.includes(r.id)) ||
        answer.visited.some((id) => !activity.regions.some((r) => r.id === id))
      )
        throw new Error('Explore each diagram region first')
      return null
    case 'DRAW':
      if (!answer.strokes?.some((s) => s.length > 1))
        throw new Error('Add a drawing first')
      return null
  }
}
