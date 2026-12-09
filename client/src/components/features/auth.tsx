import type { ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api, useSession, type User, type Session } from '../../api'
import { ActionForm, Field } from '../ui'
export function AuthPage({ register = false }: { register?: boolean }) {
  const { session, setSession } = useSession()
  const cache = useQueryClient()
  if (session && !session.user.isGuest)
    return (
      <Navigate
        to={
          session.user.role === 'TEACHER'
            ? '/teacher'
            : sessionStorage.getItem('learn:invitation')
              ? '/join'
              : '/pupil'
        }
        replace
      />
    )
  return (
    <section className="card auth">
      <p className="eyebrow">A little curiosity. A lot of possibility.</p>
      <h1>
        {register ? (
          <>
            Create an <mark>account</mark>
          </>
        ) : (
          <>
            Welcome to <mark>Learn</mark>
          </>
        )}
      </h1>
      <ActionForm
        label={register ? 'Register' : 'Sign in'}
        submit={async (data) => {
          const input = {
            email: data.get('email'),
            password: data.get('password'),
            ...(register
              ? {
                  displayName: data.get('displayName'),
                  role: data.get('role'),
                  demoAcknowledged: data.get('demo') === 'on',
                }
              : {}),
          }
          const result = await api<Session>(
            `/auth/${register ? 'register' : 'login'}`,
            'POST',
            input,
          )
          cache.clear()
          setSession(result)
        }}
      >
        {register && (
          <>
            <Field name="displayName" label="Name" />
            <label>
              Account
              <select name="role" aria-label="Account">
                <option value="TEACHER">Teacher</option>
                <option value="PUPIL">Demo pupil</option>
              </select>
            </label>
          </>
        )}
        <Field name="email" label="Email" type="email" maxLength={254} />
        <Field
          name="password"
          label="Password (at least 8 characters)"
          type="password"
          maxLength={72}
        />
        {register && (
          <label className="check">
            <input type="checkbox" name="demo" required />I am an adult trying
            Learn with fictional pupil data.
          </label>
        )}
      </ActionForm>
      <Link to={register ? '/login' : '/register'}>
        {register ? 'Already registered? Sign in' : 'Create an account'}
      </Link>
    </section>
  )
}
export function Protected({
  role,
  children,
}: {
  role: User['role']
  children: ReactNode
}) {
  const session = useSession((s) => s.session)
  if (!session) return <Navigate to="/login" replace />
  if (session.user.role !== role)
    return (
      <Navigate
        to={session.user.role === 'TEACHER' ? '/teacher' : '/pupil'}
        replace
      />
    )
  return children
}
