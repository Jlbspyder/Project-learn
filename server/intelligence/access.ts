import { db } from '../model/db.js'
import { HttpError } from '../src/http.js'

export const liveAccessMessage = 'Open an active workspace to use live AI.'
export async function assertLiveAccess(userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { status: true },
  })
  if (!user || user.status !== 'ACTIVE')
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
