import {
  interactiveActivitySchema,
  type InteractiveActivity,
} from '../intelligence/tutor-contracts.js'
import type { ActivityAnswer } from '../intelligence/activity-grading.js'

export const activityTypes = [
  'MATCH',
  'SORT',
  'ORDER',
  'BLANK',
  'LABEL',
  'FRACTION_BUILD',
  'COUNT_GROUP',
  'REGION',
  'DRAW',
] as const
export function activityFixture(
  type: (typeof activityTypes)[number],
  sourceIds: string[] = [],
): InteractiveActivity {
  const base = {
    version: 2,
    id: `synthetic-${type.toLowerCase().replaceAll('_', '-')}`,
    question: `Synthetic ${type} activity`,
    hint: 'Look at each part carefully.',
    explanation: 'Compare each part with your lesson and try the idea again.',
    sourceIds,
  }
  const items = [
    { id: 'a', label: 'Root' },
    { id: 'b', label: 'Leaf' },
  ]
  const targets = [
    { id: 'x', label: 'Below ground', x: 50, y: 90 },
    { id: 'y', label: 'Above ground', x: 25, y: 55 },
  ]
  const details: Record<(typeof activityTypes)[number], object> = {
    MATCH: {
      items,
      targets,
      solution: [
        { itemId: 'a', targetId: 'x' },
        { itemId: 'b', targetId: 'y' },
      ],
    },
    SORT: {
      items,
      targets,
      solution: [
        { itemId: 'a', targetId: 'x' },
        { itemId: 'b', targetId: 'y' },
      ],
    },
    LABEL: {
      diagram: 'plant',
      items,
      targets: targets.map((t, index) => ({
        ...t,
        label: `Position ${index + 1}`,
      })),
      solution: [
        { itemId: 'a', targetId: 'x' },
        { itemId: 'b', targetId: 'y' },
      ],
    },
    ORDER: {
      items: [
        { id: 'a', label: 'Plant' },
        { id: 'b', label: 'Seed' },
      ],
      solutionIds: ['b', 'a'],
    },
    BLANK: {
      items: [
        {
          id: 'a',
          label: 'Plants take up water through their ____.',
          answers: ['roots', 'root'],
        },
      ],
    },
    FRACTION_BUILD: { shape: 'bar', denominator: 4, targetNumerator: 1 },
    COUNT_GROUP: {
      assetId: 'apple',
      count: 6,
      groupSize: 2,
      expectedGroups: 3,
    },
    REGION: {
      diagram: 'plant',
      regions: [
        {
          id: 'a',
          label: 'Roots',
          x: 50,
          y: 90,
          explanation: 'Roots take up water.',
        },
        {
          id: 'b',
          label: 'Leaves',
          x: 25,
          y: 55,
          explanation: 'Leaves help the plant make food.',
        },
      ],
    },
    DRAW: { prompt: 'Draw a plant or a way to group six objects.' },
  }
  return interactiveActivitySchema.parse({
    ...base,
    type,
    ...details[type],
    ...(type === 'FRACTION_BUILD'
      ? { question: 'Shade one of four equal parts.' }
      : {}),
  })
}
export const correctAnswers: Record<
  (typeof activityTypes)[number],
  ActivityAnswer
> = {
  MATCH: {
    placements: [
      { itemId: 'a', targetId: 'x' },
      { itemId: 'b', targetId: 'y' },
    ],
  },
  SORT: {
    placements: [
      { itemId: 'a', targetId: 'x' },
      { itemId: 'b', targetId: 'y' },
    ],
  },
  LABEL: {
    placements: [
      { itemId: 'a', targetId: 'x' },
      { itemId: 'b', targetId: 'y' },
    ],
  },
  ORDER: { order: ['b', 'a'] },
  BLANK: { blanks: [{ id: 'a', value: ' roots ' }] },
  FRACTION_BUILD: { numerator: 1 },
  COUNT_GROUP: { count: 3 },
  REGION: { visited: ['a', 'b'] },
  DRAW: {
    strokes: [
      [
        { x: 25, y: 25 },
        { x: 75, y: 75 },
      ],
    ],
  },
}

export const incorrectAnswers: Partial<
  Record<(typeof activityTypes)[number], ActivityAnswer>
> = {
  MATCH: {
    placements: [
      { itemId: 'a', targetId: 'y' },
      { itemId: 'b', targetId: 'x' },
    ],
  },
  SORT: {
    placements: [
      { itemId: 'a', targetId: 'y' },
      { itemId: 'b', targetId: 'x' },
    ],
  },
  LABEL: {
    placements: [
      { itemId: 'a', targetId: 'y' },
      { itemId: 'b', targetId: 'x' },
    ],
  },
  ORDER: { order: ['a', 'b'] },
  BLANK: { blanks: [{ id: 'a', value: 'flowers' }] },
  FRACTION_BUILD: { numerator: 2 },
  COUNT_GROUP: { count: 4 },
}
