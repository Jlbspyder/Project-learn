import { Fragment, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError, useSession, type Session } from '../api'
import { ErrorMessage } from './ui'

export function SessionLoader({ children }: { children: ReactNode }) {
  const location = useLocation()
  const session = useSession((s) => s.session)
  const current = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      try {
        const result = await api<Session>('/auth/me')
        // Restore auth before rendering protected routes, preserving deep links.
        useSession.getState().setSession(result)
        return result
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          if (
            ['/', '/login', '/register'].includes(location.pathname) ||
            location.pathname.startsWith('/demo/')
          )
            return null
          const result = await api<Session>('/auth/guest', 'POST', {
            role:
              location.pathname.startsWith('/pupil') ||
              location.pathname === '/join'
                ? 'PUPIL'
                : 'TEACHER',
          })
          useSession.getState().setSession(result)
          return result
        }
        throw e
      }
    },
    staleTime: Infinity,
  })
  if (current.isPending) return <main role="status">Loading your session…</main>
  if (current.isError)
    return (
      <main>
        <ErrorMessage error={current.error} />
        <button onClick={() => void current.refetch()}>Retry connection</button>
      </main>
    )
  return <Fragment key={session?.user.id ?? 'anonymous'}>{children}</Fragment>
}
