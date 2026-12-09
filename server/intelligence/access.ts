import { db } from '../model/db.js'
import { HttpError } from '../src/http.js'

export const liveAccessMessage =
  'Live AI is available only to approved test accounts. You can still use the prepared demonstration and your saved lessons.'
export async function assertLiveAccess(userId: string) {
  const ids = (process.env.AI_TEST_USER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { status: true, isGuest: true },
  })
  if (
    !user ||
    user.status !== 'ACTIVE' ||
    user.isGuest ||
    !ids.includes(userId)
  )
    throw new HttpError(403, liveAccessMessage)
}
export function positiveSetting(
  name: string,
  fallback: number,
  integer = false,
) {
  const value = Number(process.env[name] ?? fallback)
  if (
    !Number.isFinite(value) ||
    value <= 0 ||
    (integer && !Number.isSafeInteger(value))
  )
    throw new HttpError(
      503,
      'Live AI settings need attention. Please use the prepared demonstration for now.',
    )
  return value
}
