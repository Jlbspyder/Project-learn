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
export const activitySchema = z.object({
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
export const tutorReplySchema = z.object({
  blocks: z.array(blockSchema).min(1).max(5),
  activity: activitySchema.nullable(),
  safety: z.enum(['OK', 'REDIRECT', 'UNCERTAIN']),
})
export type TutorReply = z.infer<typeof tutorReplySchema>
export type Visual = z.infer<typeof visualSchema>
export type PublicActivity = Omit<
  NonNullable<TutorReply['activity']>,
  'correctChoiceId' | 'hint' | 'explanation'
>
export type PublicReply = Omit<TutorReply, 'activity'> & {
  activity: PublicActivity | null
}
export function publicReply(reply: TutorReply): PublicReply {
  if (!reply.activity) return reply
  const { correctChoiceId, hint, explanation, ...activity } = reply.activity
  void correctChoiceId
  void hint
  void explanation
  return { ...reply, activity }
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
