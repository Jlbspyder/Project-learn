import { useState } from 'react'
import { FaRegEdit, FaRegTrashAlt } from 'react-icons/fa'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type User, type Classroom } from '../../api'
import { ActionForm, ErrorMessage, Field, Pagination } from '../ui'
import { AssignedLessons } from './lessons'
import type { Lesson } from '../../lesson-api'
import { NewLessonButton } from '../NewLessonButton'

export function Dashboard({
  role,
  classesOnly = false,
}: {
  role: User['role']
  classesOnly?: boolean
}) {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [lessonPage, setLessonPage] = useState(1)
  const deletion = useMutation({
    mutationFn: (lessonId: string) => api(`/lessons/${lessonId}`, 'DELETE'),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ['lessons'] })
    },
  })

  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () =>
      api<{ classroomCount: number; subjectCount: number | null }>(
        '/dashboard',
      ),
  })
  const classrooms = useQuery({
    queryKey: ['classrooms', page],
    queryFn: () => api<Classroom[]>(`/classrooms?page=${page}`),
  })
  const lessons = useQuery({
    queryKey: ['lessons', 'dashboard', lessonPage],
    queryFn: () => api<Lesson[]>(`/lessons?order=oldest&page=${lessonPage}`),
    enabled: role === 'TEACHER' && !classesOnly,
  })
  return (
    <>
      <div hidden={classesOnly}>
        <h1>
          {role === 'TEACHER' ? (
            <>
              <mark>Teaching</mark> dashboard
            </>
          ) : (
            <>
              <mark>Learning</mark> dashboard
            </>
          )}
        </h1>
        <p>
          {role === 'TEACHER'
            ? 'Organize your subjects and invite pupils into your classrooms.'
            : 'Choose a lesson below or pick up where you left off.'}
        </p>
        <ErrorMessage error={dashboard.error || classrooms.error} />
        {(dashboard.isError || classrooms.isError) && (
          <button
            onClick={() => {
              void dashboard.refetch()
              void classrooms.refetch()
            }}
          >
            Retry
          </button>
        )}
        {(dashboard.isPending || classrooms.isPending) && (
          <p role="status">Loading dashboard…</p>
        )}
        {role === 'PUPIL' && <AssignedLessons />}
        {role === 'TEACHER' && dashboard.data && (
          <div className="stats">
            <div>
              <strong>{dashboard.data.classroomCount}</strong> classrooms
            </div>
            {role === 'TEACHER' && (
              <div>
                <strong>{dashboard.data.subjectCount}</strong> subjects ·{' '}
                <Link to="/teacher/lessons?subjects=manage">
                  Manage in lesson library
                </Link>
              </div>
            )}
          </div>
        )}
        {role === 'TEACHER' && (
          <section className="card">
            <h2>Your lessons & uploads</h2>
            <p>
              Create a lesson to upload a recording, PDF, image or document.
            </p>
            <p>
              <NewLessonButton />
            </p>
            <ErrorMessage error={lessons.error} />
            <ErrorMessage error={deletion.error} />
            {lessons.isError && (
              <button onClick={() => void lessons.refetch()}>
                Retry lessons
              </button>
            )}
            {lessons.isPending && <p role="status">Loading your drafts…</p>}
            {lessons.data?.length === 0 && (
              <p>
                You have no drafts yet. Use the button above to create your
                first lesson.
              </p>
            )}
            {!!lessons.data?.length && (
              <>
                <h3>Drafts and lessons</h3>
                <ol
                  className="dashboard-lessons"
                  start={(lessonPage - 1) * 50 + 1}
                >
                  {lessons.data.map((lesson) => (
                    <li key={lesson.id}>
                      <div className="dashboard-lesson-title">
                        <Link
                          className="dashboard-material-title"
                          to={`/teacher/lessons/${lesson.id}/read`}
                        >
                          {lesson.title}
                        </Link>
                        <span className="dashboard-lesson-meta dashboard-lesson-date">
                          {lesson.uploadedAt ? 'Uploaded' : 'Created'}{' '}
                          <time
                            dateTime={lesson.uploadedAt ?? lesson.createdAt}
                          >
                            {new Date(
                              lesson.uploadedAt ?? lesson.createdAt,
                            ).toLocaleDateString('en-GB', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </time>
                        </span>
                        <span className="dashboard-lesson-meta">
                          {lesson.subject.name} ·{' '}
                          {lesson.status === 'DRAFT' ? 'Draft' : 'Published'}
                        </span>
                        <span className="dashboard-lesson-actions">
                          <Link
                            className="dashboard-lesson-edit"
                            aria-label="Edit"
                            title="Edit lesson"
                            to={`/teacher/lessons/${lesson.id}/edit`}
                          >
                            <FaRegEdit aria-hidden="true" size={18} />
                          </Link>
                          <button
                            className="dashboard-lesson-delete"
                            aria-label={`Delete ${lesson.title}`}
                            title="Delete lesson"
                            disabled={deletion.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete “${lesson.title}” from your library? Existing classroom assignments and published recordings will be kept.`,
                                )
                              )
                                deletion.mutate(lesson.id)
                            }}
                          >
                            <FaRegTrashAlt aria-hidden="true" size={17} />
                          </button>
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
                <Pagination
                  page={lessonPage}
                  setPage={setLessonPage}
                  hasNext={lessons.data.length === 50}
                />
                <Link to="/teacher/lessons">View all lessons and drafts</Link>
              </>
            )}
          </section>
        )}
      </div>
      <details
        className="dashboard-classroom-tools"
        open={role === 'TEACHER' || classrooms.data?.length === 0}
      >
        <summary>
          {role === 'TEACHER'
            ? 'Classrooms & pupil progress'
            : 'Classrooms & invitations'}
        </summary>
        <div className="columns">
          <section className="card">
            <h2>Your classrooms</h2>
            {classrooms.data?.length === 0 && <p>No classrooms yet.</p>}
            <ul>
              {classrooms.data?.map((c) => (
                <li key={c.id}>
                  {role === 'TEACHER' ? (
                    <span>{c.name}</span>
                  ) : (
                    <Link to={`/pupil/classrooms/${c.id}`}>{c.name}</Link>
                  )}
                  <p>{c.gradeBand}</p>
                  {role === 'TEACHER' && (
                    <Link
                      className="dashboard-view-progress"
                      to={`/teacher/classrooms/${c.id}#progress`}
                    >
                      View progress
                    </Link>
                  )}
                </li>
              ))}
            </ul>
            <Pagination
              page={page}
              setPage={setPage}
              hasNext={classrooms.data?.length === 50}
            />
          </section>
          <section className="card">
            <h2>
              {role === 'TEACHER' ? 'Create classroom' : 'Join classroom'}
            </h2>
            <ActionForm
              label={role === 'TEACHER' ? 'Create classroom' : 'Join classroom'}
              submit={async (data) => {
                if (role === 'TEACHER') {
                  const classroom = await api<Classroom>(
                    '/classrooms',
                    'POST',
                    {
                      name: data.get('name'),
                      gradeBand: data.get('gradeBand'),
                    },
                  )
                  await cache.invalidateQueries()
                  navigate(`/teacher/classrooms/${classroom.id}`)
                } else {
                  const result = await api<{ classroomId: string }>(
                    '/enrollments',
                    'POST',
                    { code: data.get('code') },
                  )
                  await cache.invalidateQueries()
                  navigate(`/pupil/classrooms/${result.classroomId}`)
                }
              }}
            >
              {role === 'TEACHER' ? (
                <>
                  <Field name="name" label="Classroom name" />
                  <Field name="gradeBand" label="Grade / age band" />
                </>
              ) : (
                <Field
                  name="code"
                  label="Teacher invitation code"
                  maxLength={24}
                />
              )}
            </ActionForm>
          </section>
        </div>
      </details>
    </>
  )
}
