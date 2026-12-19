import type { PublicReply } from '../../server/intelligence/tutor-contracts.js'
import type { ActivityAnswer } from '../../server/intelligence/activity-grading.js'
export type LearningSession = {
  id: string
  revision: number
  mode: 'LEARN' | 'PRACTICE'
  step: number
  turnCount: number
  busy: boolean
  lesson: { title: string; subject: string; grade: string }
  current: {
    prompt: string
    reply: PublicReply
    feedback: {
      correct: boolean | null
      choiceId: string
      explanation: string
    } | null
    activityState?: ActivityAnswer | null
    hint: string | null
    attempts: number
    continued: boolean
  } | null
  evidence: {
    id: string
    assetId: string | null
    page: number | null
    startMs: number | null
    endMs: number | null
  }[]
}
