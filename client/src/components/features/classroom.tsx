import { useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type User,
  type Classroom,
  type Enrollment,
  type Invitation,
} from '../../api'
import { ActionForm, ErrorMessage, Field, Pagination } from '../ui'
import { AssignedLessons } from './lessons'
import { TeacherProgress } from './teacher-progress'
export function ClassroomPage({ role }: { role: User['role'] }) {
  const { id } = useParams()
  const [search] = useSearchParams()
  const location = useLocation()
  const requestedTab =
    search.get('tab') ??
    (search.has('pupil') ||
    search.has('lesson') ||
    location.hash === '#progress'
      ? 'progress'
      : location.hash === '#add-pupils'
        ? 'pupils'
        : 'overview')
  const tab = ['overview', 'lessons', 'pupils', 'progress'].includes(
    requestedTab,
  )
    ? requestedTab
    : 'overview'
  function tabLink(value: string) {
    const next = new URLSearchParams(search)
    next.set('tab', value)
    return `?${next}`
  }
  const cache = useQueryClient()
  const [page, setPage] = useState(1)
  const [invitePage, setInvitePage] = useState(1)
  const [error, setError] = useState<unknown>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const classroom = useQuery({
    queryKey: ['classroom', id],
    queryFn: () => api<Classroom>(`/classrooms/${id}`),
  })

  const enrollments = useQuery({
    queryKey: ['enrollments', id, page],
    queryFn: () =>
      api<Enrollment[]>(`/classrooms/${id}/enrollments?page=${page}`),
    enabled: role === 'TEACHER' && classroom.isSuccess,
  })
  const invitations = useQuery({
    queryKey: ['invitations', id, invitePage],
    queryFn: () =>
      api<Invitation[]>(`/classrooms/${id}/invitations?page=${invitePage}`),
    enabled: role === 'TEACHER' && classroom.isSuccess,
  })
  async function remove(path: string) {
    setBusy(true)
    setError(null)
    try {
      await api(path, 'DELETE')
      await cache.invalidateQueries()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const c = classroom.data
  return (
    <div className="classroom-page">
      <ErrorMessage
        error={
          error || classroom.error || enrollments.error || invitations.error
        }
      />
      {(classroom.isError || enrollments.isError || invitations.isError) && (
        <button onClick={() => void cache.invalidateQueries()}>Retry</button>
      )}
      {classroom.isPending && <p role="status">Loading classroom…</p>}
      {c && (
        <>
          <h1 className='light'>{c.name}</h1>
          <p className="classroom-grade">Age band: {c.gradeBand}</p>
          {role === 'TEACHER' && (
            <>
              <nav className="classroom-tabs" aria-label="Classroom sections">
                {['overview', 'lessons', 'pupils', 'progress'].map((value) => (
                  <Link
                    key={value}
                    to={tabLink(value)}
                    aria-current={tab === value ? 'page' : undefined}
                  >
                    {value[0].toUpperCase() + value.slice(1)}
                  </Link>
                ))}
              </nav>
              {(tab === 'overview' || tab === 'progress') && (
                <TeacherProgress
                  classroomId={c.id}
                  summaryOnly={tab === 'overview'}
                />
              )}
            </>
          )}
          {role === 'TEACHER' && (
            <div hidden={tab !== 'lessons'}>
              <p>
                <Link
                  className="primary-link"
                  to={`/teacher/lessons/new?classroom=${id}`}
                >
                  Create lesson
                </Link>
              </p>
              <AssignedLessons classroomId={id} teacher />
            </div>
          )}
          {role === 'PUPIL' ? (
            <section className="card">
              <h2>Your classroom</h2>
              <p>
                You are enrolled. Your teacher's assigned lessons appear below.
              </p>
            </section>
          ) : (
            <>
              <div
                className="columns"
                hidden={tab !== 'overview' && tab !== 'pupils'}
              >
                <section className="card" hidden={tab !== 'overview'}>
                  <details>
                    <summary>Classroom settings</summary>
                    <ActionForm
                      key={`${c.id}-${c.name}-${c.gradeBand}`}
                      submit={async (data) => {
                        await api(`/classrooms/${id}`, 'PATCH', {
                          name: data.get('name'),
                          gradeBand: data.get('gradeBand'),
                        })
                        await cache.invalidateQueries()
                      }}
                    >
                      <Field
                        name="name"
                        label="Classroom name"
                        defaultValue={c.name}
                      />
                      <Field
                        name="gradeBand"
                        label="Grade / age band"
                        defaultValue={c.gradeBand}
                      />
                    </ActionForm>
                  </details>
                </section>
                <section className="card" hidden={tab !== 'pupils'}>
                  <h2 id="add-pupils">Add or invite pupils</h2>
                  <ActionForm
                    label="Add pupil"
                    successMessage="Pupil enrolled. They can sign in and see this classroom’s lessons."
                    submit={async (data) => {
                      await api(`/classrooms/${id}/enrollments`, 'POST', {
                        email: data.get('email'),
                      })
                      await cache.invalidateQueries({
                        queryKey: ['enrollments', id],
                      })
                      await cache.invalidateQueries({
                        queryKey: ['teacher-progress'],
                      })
                    }}
                  >
                    <Field
                      name="email"
                      label="Existing pupil email"
                      type="email"
                      maxLength={254}
                    />
                  </ActionForm>
                  <p>
                    Or share a private invitation link with an authorized adult
                    operating a fictional pupil account. Pupils join once; no
                    classroom password is needed.
                  </p>
                  <ActionForm
                    label="Generate invitation"
                    submit={async (data) => {
                      const result = await api<{ code: string }>(
                        `/classrooms/${id}/invitations`,
                        'POST',
                        {
                          expiresInHours: Number(data.get('hours') || 168),
                          usageLimit: Number(data.get('limit') || 30),
                        },
                      )
                      setCode(result.code)
                      await cache.invalidateQueries({
                        queryKey: ['invitations', id],
                      })
                    }}
                  >
                    <details>
                      <summary>Invitation options</summary>
                      <label>
                        Expires in hours (1–168)
                        <input
                          name="hours"
                          type="number"
                          min="1"
                          max="168"
                          defaultValue="168"
                          required
                        />
                      </label>
                      <label>
                        Maximum uses (1–100)
                        <input
                          name="limit"
                          type="number"
                          min="1"
                          max="100"
                          defaultValue="30"
                          required
                        />
                      </label>
                    </details>
                  </ActionForm>
                  {code && (
                    <div role="status">
                      <label>
                        Private invitation link
                        <input
                          readOnly
                          value={`${window.location.origin}/join#code=${code}`}
                          onFocus={(event) => event.target.select()}
                        />
                      </label>
                      <p>
                        Share this link privately. The recipient signs in before
                        joining.
                      </p>
                      Invitation code: <code>{code}</code> — copy it now.
                    </div>
                  )}
                </section>
              </div>
              <section className="card" hidden={tab !== 'pupils'}>
                <h2>Enrolled pupils</h2>
                {enrollments.isPending && <p role="status">Loading pupils…</p>}
                {enrollments.data?.length === 0 && (
                  <p>No pupils enrolled yet.</p>
                )}
                <ul>
                  {enrollments.data?.map((e) => (
                    <li key={e.id}>
                      {e.pupil.displayName}{' '}
                      <button
                        disabled={busy}
                        onClick={() =>
                          remove(`/classrooms/${id}/enrollments/${e.pupil.id}`)
                        }
                      >
                        Remove {e.pupil.displayName}
                      </button>
                    </li>
                  ))}
                </ul>
                <Pagination
                  page={page}
                  setPage={setPage}
                  hasNext={enrollments.data?.length === 50}
                />
              </section>
              <section className="card" hidden={tab !== 'pupils'}>
                <details>
                  <summary>Manage invitations</summary>
                  {invitations.isPending && (
                    <p role="status">Loading invitations…</p>
                  )}
                  {invitations.data?.length === 0 && <p>No invitations yet.</p>}
                  <ul>
                    {invitations.data?.map((i) => (
                      <li key={i.id}>
                        Expires {new Date(i.expiresAt).toLocaleString()} ·{' '}
                        {i.uses}/{i.usageLimit} used ·{' '}
                        {i.revokedAt
                          ? 'Revoked'
                          : new Date(i.expiresAt) <= new Date()
                            ? 'Expired'
                            : i.uses >= i.usageLimit
                              ? 'Exhausted'
                              : 'Active'}{' '}
                        {!i.revokedAt && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              remove(`/classrooms/${id}/invitations/${i.id}`)
                            }
                          >
                            Revoke invitation
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <Pagination
                    page={invitePage}
                    setPage={setInvitePage}
                    hasNext={invitations.data?.length === 50}
                  />
                </details>
              </section>
            </>
          )}
          {role === 'PUPIL' && <AssignedLessons classroomId={id} />}
        </>
      )}
    </div>
  )
}
