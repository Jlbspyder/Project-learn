import { create } from 'zustand'
import {
  displayErrorMessage,
  generalErrorMessage,
  requestErrorMessage,
} from './error-messages'

export type User = {
  id: string
  displayName: string
  designation?: string
  teachingSubjects?: string
  avatarUrl?: string | null
  avatarRevision?: number
  email: string
  isGuest?: boolean
  role: 'TEACHER' | 'PUPIL'
}
export type Session = { user: User; csrfToken: string }
export const useSession = create<{
  session: Session | null
  setSession: (session: Session | null) => void
}>((set) => ({ session: null, setSession: (session) => set({ session }) }))
export class ApiError extends Error {
  status: number
  constructor(message: string, status: number, options?: ErrorOptions) {
    super(message, options)
    this.status = status
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  data?: unknown,
): Promise<T> {
  const csrf = useSession.getState().session?.csrfToken
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  }).catch((cause) => {
    throw new ApiError(displayErrorMessage(cause), 0, { cause })
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    if (response.status === 401) useSession.getState().setSession(null)
    throw new ApiError(
      requestErrorMessage(response.status, body),
      response.status,
    )
  }
  if (response.status === 204) return undefined as T
  return response.json().catch((cause) => {
    throw new ApiError(generalErrorMessage, response.status, { cause })
  })
}

export type Classroom = { id: string; name: string; gradeBand: string }
// Selectors must include authorized records beyond the first server page.
export async function allPages<T>(path: string): Promise<T[]> {
  const result: T[] = []
  for (let page = 1; ; page++) {
    const items = await api<T[]>(
      `${path}${path.includes('?') ? '&' : '?'}page=${page}`,
    )
    result.push(...items)
    if (items.length < 50) return result
  }
}
export type Subject = { id: string; name: string; description: string }
export type Invitation = {
  id: string
  expiresAt: string
  revokedAt: string | null
  usageLimit: number
  uses: number
}
export type Enrollment = {
  id: string
  pupil: { id: string; displayName: string }
}
