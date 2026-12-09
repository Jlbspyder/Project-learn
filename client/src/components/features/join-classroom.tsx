import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api, useSession } from '../../api'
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
        <p>
          <Link to="/login">Sign in to join</Link> or{' '}
          <Link to="/register">create an account</Link>.
        </p>
      ) : session.user.role !== 'PUPIL' ? (
        <p>
          Open this invitation while signed in to the intended pupil account.
        </p>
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
