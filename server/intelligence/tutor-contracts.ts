import { z } from 'zod'

export const illustrationIds = [
  'cat',
  'dog',
  'tree',
  'sun',
  'book',
  'apple',
  'orange',
] as const
const text = z.string().trim().min(1).max(1500)
export const fractionSchema = z.object({
  type: z.literal('fraction'),
  shape: z.enum(['circle', 'bar', 'pizza', 'orange']),
  numerator: z.number().int().min(0).max(12),
  denominator: z.number().int().min(1).max(12),
})
export const visualSchema = z.discriminatedUnion('type', [
  fractionSchema,
  z.object({
    type: z.literal('objects'),
    assetId: z.enum(illustrationIds),
    count: z.number().int().min(1).max(12),
    highlighted: z.number().int().min(0).max(12),
  }),
  z.object({
    type: z.literal('illustration'),
    assetId: z.string().min(1).max(80),
    alt: text,
  }),
])
const provenance = {
  origin: z.enum(['LESSON', 'EXTRA']),
  sourceIds: z.array(z.string().min(1).max(100)).max(6),
}
export const blockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), title: text, text, ...provenance }),
  z.object({
    type: z.literal('worked'),
    title: text,
    steps: z.array(text).min(1).max(6),
    ...provenance,
  }),
  z.object({
    type: z.literal('visual'),
    title: text,
    text,
    visual: visualSchema,
    ...provenance,
  }),
])
export const choiceActivitySchema = z.object({
  type: z.enum(['TEXT_SELECT', 'PICTURE_SELECT', 'FRACTION_SELECT']),
  question: text,
  choices: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9-]{1,30}$/),
        label: z.string().min(1).max(200),
        visual: visualSchema.nullable(),
      }),
    )
    .min(2)
    .max(4),
  targetFraction: z
    .object({
      numerator: z.number().int().min(0).max(12),
      denominator: z.number().int().min(1).max(12),
    })
    .nullable(),
  correctChoiceId: z.string().min(1).max(30),
  hint: text,
  explanation: text,
  sourceIds: z.array(z.string().min(1).max(100)).max(6),
})
const itemId = z.string().regex(/^[a-z0-9-]{1,30}$/)
const item = z.object({ id: itemId, label: z.string().trim().min(1).max(200) })
const position = { x: z.number().min(5).max(95), y: z.number().min(5).max(95) }
const activityBase = {
  version: z.literal(2),
  id: itemId,
  question: text,
  hint: text,
  explanation: text,
  sourceIds: z.array(z.string().min(1).max(100)).max(6),
}
const mappingFields = {
  items: z.array(item).min(2).max(8),
  targets: z.array(item.extend(position)).min(2).max(8),
  solution: z
    .array(z.object({ itemId, targetId: itemId }))
    .min(2)
    .max(8),
}
export const interactiveActivitySchema = z.discriminatedUnion('type', [
  z.object({ ...activityBase, ...mappingFields, type: z.literal('MATCH') }),
  z.object({ ...activityBase, ...mappingFields, type: z.literal('SORT') }),
  z.object({
    ...activityBase,
    ...mappingFields,
    type: z.literal('LABEL'),
    diagram: z.enum(['plant', 'water-cycle', 'parts']),
  }),
  z.object({
    ...activityBase,
    type: z.literal('ORDER'),
    items: z.array(item).min(2).max(8),
    solutionIds: z.array(itemId).min(2).max(8),
  }),
  z.object({
    ...activityBase,
    type: z.literal('BLANK'),
    items: z
      .array(
        z.object({
          id: itemId,
          label: text,
          answers: z.array(z.string().trim().min(1).max(100)).min(1).max(5),
        }),
      )
      .min(1)
      .max(5),
  }),
  z.object({
    ...activityBase,
    type: z.literal('FRACTION_BUILD'),
    shape: z.enum(['bar', 'circle']),
    denominator: z.number().int().min(2).max(12),
    targetNumerator: z.number().int().min(0).max(12),
  }),
  z.object({
    ...activityBase,
    type: z.literal('COUNT_GROUP'),
    assetId: z.enum(illustrationIds),
    count: z.number().int().min(1).max(20),
    groupSize: z.number().int().min(1).max(10),
    expectedGroups: z.number().int().min(1).max(20),
  }),
  z.object({
    ...activityBase,
    type: z.literal('REGION'),
    diagram: z.enum(['plant', 'water-cycle', 'parts']),
    regions: z
      .array(item.extend({ ...position, explanation: text }))
      .min(2)
      .max(8),
  }),
  z.object({ ...activityBase, type: z.literal('DRAW'), prompt: text }),
])
export const activitySchema = z.union([
  choiceActivitySchema,
  interactiveActivitySchema,
])
export const tutorReplySchema = z.object({
  blocks: z.array(blockSchema).min(1).max(5),
  activity: activitySchema.nullable(),
  safety: z.enum(['OK', 'REDIRECT', 'UNCERTAIN']),
})
export type TutorReply = z.infer<typeof tutorReplySchema>
export type Visual = z.infer<typeof visualSchema>
export type ChoiceActivity = z.infer<typeof choiceActivitySchema>
export type InteractiveActivity = z.infer<typeof interactiveActivitySchema>
type PublicInteractive<T> = T extends InteractiveActivity
  ? Omit<
      T,
      | 'hint'
      | 'explanation'
      | 'solution'
      | 'solutionIds'
      | 'targetNumerator'
      | 'expectedGroups'
      | 'items'
    > &
      (T extends { items: infer I }
        ? {
            items: I extends { id: string; label: string }[]
              ? { id: string; label: string }[]
              : never
          }
        : object)
  : never
export type PublicActivity =
  | Omit<ChoiceActivity, 'correctChoiceId' | 'hint' | 'explanation'>
  | PublicInteractive<InteractiveActivity>
export const isChoiceActivity = (
  activity: NonNullable<TutorReply['activity']>,
): activity is ChoiceActivity => 'choices' in activity
export type PublicReply = Omit<TutorReply, 'activity'> & {
  activity: PublicActivity | null
}
export function publicReply(reply: TutorReply): PublicReply {
  if (!reply.activity) return reply
  const activity = JSON.parse(JSON.stringify(reply.activity))
  for (const key of [
    'correctChoiceId',
    'hint',
    'explanation',
    'solution',
    'solutionIds',
    'targetNumerator',
    'expectedGroups',
  ])
    delete activity[key]
  if (activity.type === 'BLANK')
    activity.items = activity.items.map(
      (entry: { id: string; label: string }) => ({
        id: entry.id,
        label: entry.label,
      }),
    )
  return { ...reply, activity: activity as PublicActivity }
}
export function validateTutorReply(
  reply: TutorReply,
  sourceIds: string[],
  imageIds: string[],
) {
  const checkSources = (ids: string[]) => {
    if (ids.some((id) => !sourceIds.includes(id)))
      throw new Error('Unknown lesson evidence')
  }
  const checkVisual = (visual: Visual) => {
    if (visual.type === 'fraction') {
      if (visual.numerator > visual.denominator)
        throw new Error('Invalid fraction')
    } else if (visual.type === 'objects') {
      if (visual.highlighted > visual.count)
        throw new Error('Invalid object count')
    } else if (![...illustrationIds, ...imageIds].includes(visual.assetId))
      throw new Error('Unknown illustration')
  }
  const checkExample = (visual: Visual, context: string) => {
    if (visual.type !== 'fraction') return
    const named = ['pizza', 'orange'].filter((object) =>
      new RegExp(`\\b${object}s?\\b`, 'i').test(context),
    )
    if (named.length === 1 && visual.shape !== named[0])
      throw new Error('Fraction picture does not match the example')
  }
  for (const block of reply.blocks) {
    checkSources(block.sourceIds)
    if (block.origin === 'LESSON' && !block.sourceIds.length)
      throw new Error('Lesson explanation needs evidence')
    if (block.type === 'visual') {
      checkVisual(block.visual)
      checkExample(block.visual, `${block.title} ${block.text}`)
    }
  }
  const activity = reply.activity
  if (activity) {
    checkSources(activity.sourceIds)
    if (!isChoiceActivity(activity)) {
      validateInteractiveActivity(activity)
      return reply
    }
    if (
      new Set(activity.choices.map((c) => c.id)).size !==
        activity.choices.length ||
      !activity.choices.some((c) => c.id === activity.correctChoiceId)
    )
      throw new Error('Invalid answer choices')
    for (const choice of activity.choices) {
      if (choice.visual) {
        checkVisual(choice.visual)
        checkExample(choice.visual, activity.question)
      }
      if (activity.type === 'TEXT_SELECT' && choice.visual)
        throw new Error('Text choice has unexpected image')
      if (
        activity.type === 'PICTURE_SELECT' &&
        choice.visual?.type !== 'illustration'
      )
        throw new Error('Missing picture')
      if (
        activity.type === 'FRACTION_SELECT' &&
        choice.visual?.type !== 'fraction'
      )
        throw new Error('Missing fraction')
    }
    if (activity.type === 'FRACTION_SELECT') {
      const target = activity.targetFraction
      if (!target || target.numerator > target.denominator)
        throw new Error('Invalid target fraction')
      const matches = activity.choices.filter(
        (c) =>
          c.visual?.type === 'fraction' &&
          c.visual.numerator * target.denominator ===
            target.numerator * c.visual.denominator,
      )
      if (matches.length !== 1 || matches[0].id !== activity.correctChoiceId)
        throw new Error('Fraction grading disagrees with diagram')
    } else if (activity.targetFraction)
      throw new Error('Unexpected fraction target')
  }
  return reply
}

export function validateInteractiveActivity(activity: InteractiveActivity) {
  const unique = (ids: string[]) => new Set(ids).size === ids.length
  if ('items' in activity && !unique(activity.items.map((i) => i.id)))
    throw new Error('Duplicate activity item IDs')
  if ('targets' in activity) {
    if (
      !unique(activity.targets.map((i) => i.id)) ||
      !unique(activity.solution.map((i) => i.itemId)) ||
      activity.solution.length !== activity.items.length ||
      activity.items.some(
        (i) => !activity.solution.some((s) => s.itemId === i.id),
      ) ||
      activity.solution.some(
        (s) => !activity.targets.some((t) => t.id === s.targetId),
      )
    )
      throw new Error('Invalid activity mapping')
    if (
      activity.type !== 'SORT' &&
      (activity.targets.length !== activity.items.length ||
        !unique(activity.solution.map((s) => s.targetId)))
    )
      throw new Error('Matching needs one target per item')
  }
  if (
    activity.type === 'ORDER' &&
    (!unique(activity.solutionIds) ||
      activity.solutionIds.length !== activity.items.length ||
      activity.solutionIds.some(
        (id) => !activity.items.some((i) => i.id === id),
      ))
  )
    throw new Error('Invalid sequence')
  if (
    activity.type === 'BLANK' &&
    activity.items.some((i) => !i.label.includes('____'))
  )
    throw new Error('Blank prompt needs a visible gap')
  if (
    activity.type === 'FRACTION_BUILD' &&
    activity.targetNumerator > activity.denominator
  )
    throw new Error('Invalid fraction total')
  if (
    activity.type === 'COUNT_GROUP' &&
    activity.expectedGroups * activity.groupSize !== activity.count
  )
    throw new Error('Invalid grouping total')
  if (activity.type === 'REGION' && !unique(activity.regions.map((i) => i.id)))
    throw new Error('Duplicate diagram regions')
}
