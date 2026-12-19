import type { PublicActivity } from '../../server/intelligence/tutor-contracts'
import type { ActivityAnswer } from '../../server/intelligence/activity-grading'
export function activityDefaults(
  activity: Exclude<PublicActivity, { choices: unknown }>,
  answer: ActivityAnswer,
): ActivityAnswer {
  if (activity.type === 'ORDER')
    return { order: activity.items.map((i) => i.id), ...answer }
  if (activity.type === 'FRACTION_BUILD') return { numerator: 0, ...answer }
  if (activity.type === 'COUNT_GROUP') return { count: 0, ...answer }
  return answer
}
