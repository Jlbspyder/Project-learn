import type { IntelligenceProvider } from '../intelligence/provider.js'
import { emptyContent } from '../intelligence/contracts.js'

// Test-only deterministic provider. Never selected through application environment.
export const workflowFixtureProvider: IntelligenceProvider = {
  async transcribe() {
    return 'A quarter is one of four equal parts. Equal parts are the same size.'
  },
  async reason(schema, prompt) {
    const evidence = JSON.parse(
      prompt
        .split('BEGIN UNTRUSTED EVIDENCE JSON\n')[1]
        .split('\nEND UNTRUSTED EVIDENCE JSON')[0],
    ) as { id: string }[]
    const settings = JSON.parse(
      prompt.split('Teacher settings: ')[1].split('\n')[0],
    ) as { quantity: number; difficulty: string; types: string[] }
    const sourceIds = [evidence[0].id]
    return schema.parse({
      ...emptyContent,
      summary: [{ text: 'A quarter is one of four equal parts.', sourceIds }],
      concepts: [{ text: 'Equal parts have the same size.', sourceIds }],
      objectives: [{ text: 'Recognize a quarter.', sourceIds }],
      questions: Array.from({ length: settings.quantity }, (_, index) => ({
        id: `q${index + 1}`,
        type: settings.types[index % settings.types.length],
        difficulty: settings.difficulty,
        question: 'How many equal parts make quarters?',
        options: [],
        expectedAnswer: 'Four',
        alternatives: ['4'],
        explanation: 'The lesson describes four equal parts.',
        markingCriteria: ['States four equal parts'],
        objective: 'Recognize a quarter',
        sourceIds,
      })),
    })
  },
}
