import { create } from 'zustand'

export type User = {
  id: string
  displayName: string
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
  constructor(message: string, status: number) {
    super(message)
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
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    if (response.status === 401) useSession.getState().setSession(null)
    const details = body?.error?.details
      ?.map(
        (d: { field: string; message: string }) => {
          if (d.field === 'gradeBand')
            return 'Enter a class level, such as Primary 2, then try again.'
          return `${d.field}: ${d.message}`
        },
      )
      .join('; ')
    throw new ApiError(
      details || body?.error?.message || 'Request failed. Please try again.',
      response.status,
    )
  }
  return response.status === 204 ? (undefined as T) : response.json()
}

export type Classroom = { id: string; name: string; gradeBand: string }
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
