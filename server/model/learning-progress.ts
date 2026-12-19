import type { TutorSession } from '@prisma/client'
import type { TutorTurn } from '../intelligence/tutor.js'

// Only the retained session window; never lifetime performance or official grades.
export function sessionProgress(
  session: TutorSession | undefined,
  now = new Date(),
) {
  if (!session)
    return { state: 'NONE' as const, lastActivityAt: null, metrics: null }
  const history = session.turns as unknown as TutorTurn[]
  const dates = history.flatMap((turn) =>
    turn.lastActivityAt ? [turn.lastActivityAt] : [],
  )
  const lastActivityAt = dates.sort().at(-1) ?? null
  if (session.expiresAt <= now)
    return { state: 'EXPIRED' as const, lastActivityAt, metrics: null }
  const activities = history.filter((turn) => !!turn.reply.activity)
  const graded = activities.filter(
    (turn) => !['DRAW', 'REGION'].includes(turn.reply.activity!.type),
  )
  const attempted = graded.filter((turn) => turn.submissions.length > 0)
  const successful = attempted.filter((turn) =>
    turn.submissions.some((answer) => answer.correct),
  )
  const assistedKnown = successful.filter(
    (turn) =>
      turn.submissions.find((answer) => answer.correct)?.hintUsed !== undefined,
  )
  return {
    state: history.length ? ('STARTED' as const) : ('OPENED' as const),
    lastActivityAt,
    metrics: {
      responses: history.length,
      activityTypes: [
        ...new Set(activities.map((turn) => turn.reply.activity!.type)),
      ].map((type) => {
        const selected = activities.filter(
          (turn) => turn.reply.activity!.type === type,
        )
        return {
          type,
          activities: selected.length,
          attempts: selected.reduce(
            (sum, turn) => sum + turn.submissions.length,
            0,
          ),
          firstCorrect: selected.filter(
            (turn) => turn.submissions[0]?.correct === true,
          ).length,
          hinted: selected.filter((turn) => turn.hintsUsed).length,
          retries: selected.reduce(
            (sum, turn) => sum + (turn.retriesUsed ?? 0),
            0,
          ),
          ungraded: type === 'DRAW' || type === 'REGION',
        }
      }),
      explorationsCompleted: activities.filter(
        (turn) =>
          ['DRAW', 'REGION'].includes(turn.reply.activity!.type) &&
          turn.submissions.length > 0,
      ).length,
      responsesCompleted: history.filter((turn) => turn.continued).length,
      questions: activities.length,
      questionsCompleted: activities.filter((turn) => turn.continued).length,
      attempted: attempted.length,
      firstCorrect: attempted.filter((turn) => turn.submissions[0].correct)
        .length,
      firstIncorrect: attempted.filter((turn) => !turn.submissions[0].correct)
        .length,
      eventualCorrect: successful.length,
      afterRetryCorrect: successful.filter(
        (turn) => turn.submissions.length > 1,
      ).length,
      withHintCorrect: assistedKnown.filter(
        (turn) => turn.submissions.find((answer) => answer.correct)?.hintUsed,
      ).length,
      hintOutcomeUnknown: successful.length - assistedKnown.length,
      hintedActivities: activities.filter((turn) => turn.hintsUsed).length,
      retries: activities.every((turn) => turn.retriesUsed !== undefined)
        ? activities.reduce((sum, turn) => sum + (turn.retriesUsed ?? 0), 0)
        : null,
    },
  }
}
