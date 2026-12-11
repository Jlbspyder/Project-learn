import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api, useSession, type Session } from '../../api'
import { ActionForm } from '../ui'

export function JoinClassroom() {
  const session = useSession((state) => state.session),
    navigate = useNavigate(),
    cache = useQueryClient()
  const [code] = useState(
    () =>
      new URLSearchParams(window.location.hash.slice(1)).get('code') ??
      sessionStorage.getItem('learn:invitation') ??
      '',
  )
  useEffect(() => {
    if (code) sessionStorage.setItem('learn:invitation', code)
  }, [code])
  return (
    <section className="card auth">
      <h1>Join your classroom</h1>
      <p>
        Join once to see your teacher’s lessons whenever you sign in. Keep this
        invitation private.
      </p>
      {!session ? (
        <>
          <p>
            <Link to="/login">Sign in to join</Link> or{' '}
            <Link to="/register">create an account</Link>.
          </p>
          <ActionForm
            label="Continue as guest pupil"
            successMessage=""
            submit={async () => {
              const result = await api<Session>('/auth/guest', 'POST', {
                role: 'PUPIL',
              })
              cache.clear()
              useSession.getState().setSession(result)
            }}
          >
            <></>
          </ActionForm>
        </>
      ) : session.user.role !== 'PUPIL' ? (
        <>
          <p>
            {session.user.isGuest
              ? 'Continue as a guest pupil to join this classroom.'
              : 'You are signed in as a teacher. Use a pupil account to join this classroom.'}
          </p>
          <ActionForm
            label={
              session.user.isGuest
                ? 'Continue as guest pupil'
                : 'Sign in with a pupil account'
            }
            successMessage=""
            submit={async () => {
              if (session.user.isGuest) {
                const result = await api<Session>('/auth/guest', 'POST', {
                  role: 'PUPIL',
                })
                cache.clear()
                useSession.getState().setSession(result)
              } else {
                await api('/auth/logout', 'POST')
                cache.clear()
                useSession.getState().setSession(null)
                navigate('/login')
              }
            }}
          >
            <></>
          </ActionForm>
        </>
      ) : (
        <ActionForm
          label="Join classroom"
          submit={async () => {
            const result = await api<{ classroomId: string }>(
              '/enrollments',
              'POST',
              { code },
            )
            sessionStorage.removeItem('learn:invitation')
            await cache.invalidateQueries()
            navigate(`/pupil/classrooms/${result.classroomId}`, {
              replace: true,
            })
          }}
        >
          <label>
            Invitation code
            <input required value={code} readOnly />
          </label>
        </ActionForm>
      )}
    </section>
  )
}
