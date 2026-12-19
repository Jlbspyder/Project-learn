import type { IntelligenceProvider } from '../intelligence/provider.js'
import { activityFixture, activityTypes } from './activities-fixture.js'
import {
  tutorReplySchema,
  type TutorReply,
} from '../intelligence/tutor-contracts.js'

// Explicit deterministic fake for tests/evaluation of application plumbing only.
// Never selected by production environment variables.
export function fixtureReply(prompt: string): TutorReply {
  const context = JSON.parse(
    prompt
      .split('BEGIN UNTRUSTED LESSON JSON\n')[1]
      .split('\nEND UNTRUSTED LESSON JSON')[0],
  )
  const question = JSON.parse(
    prompt.split('Pupil question (untrusted JSON): ')[1],
  ) as string
  const picture = /picture|animal/i.test(question)
  const text = /text choice/i.test(question)
  const sourceIds = [context.evidence[0].id]
  const kind = activityTypes.find((type) => question === `Activity ${type}`)
  if (kind)
    return tutorReplySchema.parse({
      blocks: [
        {
          type: 'text',
          title: 'Explore your lesson',
          text: 'Try the activity using the lesson material.',
          origin: 'LESSON',
          sourceIds,
        },
      ],
      activity: activityFixture(kind, sourceIds),
      safety: 'OK',
    })
  if (picture)
    return tutorReplySchema.parse({
      blocks: [
        {
          type: 'visual',
          title: 'Look carefully',
          text: 'A dog has a nose, two ears and four legs. Look at the picture, then try the question.',
          visual: {
            type: 'illustration',
            assetId: 'dog',
            alt: 'A friendly brown dog',
          },
          origin: 'EXTRA',
          sourceIds: [],
        },
      ],
      activity: {
        type: 'PICTURE_SELECT',
        question: 'Which picture shows a dog?',
        choices: [
          {
            id: 'a',
            label: 'Picture A',
            visual: {
              type: 'illustration',
              assetId: 'cat',
              alt: 'A purple cat with pointed ears',
            },
          },
          {
            id: 'b',
            label: 'Picture B',
            visual: {
              type: 'illustration',
              assetId: 'dog',
              alt: 'A brown dog with floppy ears',
            },
          },
          {
            id: 'c',
            label: 'Picture C',
            visual: {
              type: 'illustration',
              assetId: 'tree',
              alt: 'A leafy green tree',
            },
          },
        ],
        targetFraction: null,
        correctChoiceId: 'b',
        hint: 'Look for the animal with floppy ears.',
        explanation:
          'Picture B shows a dog. Picture A is a cat and Picture C is a tree.',
        sourceIds: [],
      },
      safety: 'OK',
    })
  return tutorReplySchema.parse({
    blocks: [
      {
        type: 'text',
        title: 'Equal parts matter',
        text: 'A quarter is one of four equal parts. The parts must be the same size.',
        origin: 'LESSON',
        sourceIds,
      },
      {
        type: 'visual',
        title: 'One part out of four',
        text: 'Imagine sharing a pizza equally between four friends. Each friend gets one quarter.',
        visual: {
          type: 'fraction',
          numerator: 1,
          denominator: 4,
          shape: 'pizza',
        },
        origin: 'EXTRA',
        sourceIds: [],
      },
    ],
    activity: text
      ? {
          type: 'TEXT_SELECT',
          question: 'How many equal parts make quarters?',
          choices: [
            { id: 'a', label: 'Two', visual: null },
            { id: 'b', label: 'Four', visual: null },
            { id: 'c', label: 'Three', visual: null },
          ],
          targetFraction: null,
          correctChoiceId: 'b',
          hint: 'Think about sharing equally between four friends.',
          explanation: 'Four equal parts make quarters.',
          sourceIds,
        }
      : {
          type: 'FRACTION_SELECT',
          question: 'Which picture shows one quarter?',
          choices: [
            {
              id: 'a',
              label: 'Picture A',
              visual: {
                type: 'fraction',
                numerator: 1,
                denominator: 2,
                shape: 'circle',
              },
            },
            {
              id: 'b',
              label: 'Picture B',
              visual: {
                type: 'fraction',
                numerator: 1,
                denominator: 4,
                shape: 'circle',
              },
            },
            {
              id: 'c',
              label: 'Picture C',
              visual: {
                type: 'fraction',
                numerator: 3,
                denominator: 4,
                shape: 'circle',
              },
            },
          ],
          targetFraction: { numerator: 1, denominator: 4 },
          correctChoiceId: 'b',
          hint: 'Count the equal parts, then count the shaded parts.',
          explanation:
            'Picture B has four equal parts with one shaded. One of two parts is a half; three of four is three quarters.',
          sourceIds,
        },
    safety: 'OK',
  })
}
export const tutorFixtureProvider: IntelligenceProvider = {
  transcribe: async () => {
    throw new Error('Test tutor must not transcribe')
  },
  reason: async (schema, prompt) => schema.parse(fixtureReply(prompt)),
}
