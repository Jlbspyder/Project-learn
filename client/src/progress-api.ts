export type SessionProgress = {
  state: 'NONE' | 'OPENED' | 'STARTED' | 'EXPIRED'
  lastActivityAt: string | null
  metrics: null | {
    responses: number
    activityTypes?: {
      type: string
      activities: number
      attempts: number
      firstCorrect: number
      hinted: number
      retries: number
      ungraded: boolean
    }[]
    explorationsCompleted?: number
    responsesCompleted: number
    questions: number
    questionsCompleted: number
    attempted: number
    firstCorrect: number
    firstIncorrect: number
    eventualCorrect: number
    afterRetryCorrect: number
    withHintCorrect: number
    hintOutcomeUnknown: number
    hintedActivities: number
    retries: number | null
  }
}
export type ProgressRow = {
  pupilId: string
  assignmentId: string
  hasActivity: boolean
  historyUnavailable: boolean
  lastActivityAt: string | null
  learn: SessionProgress
  practice: SessionProgress
  recordings: {
    id: string
    name: string
    durationMs: number | null
    positionMs: number | null
    ended: boolean
    lastActivityAt: string | null
  }[]
}
export type ClassroomProgress = {
  classroom: { id: string; name: string }
  pupilCount: number
  lessonCount: number
  pupils: { id: string; displayName: string }[]
  lessons: { id: string; title: string; subject: string; assignedAt: string }[]
  hasMorePupils: boolean
  hasMoreLessons: boolean
  rows: ProgressRow[]
}
