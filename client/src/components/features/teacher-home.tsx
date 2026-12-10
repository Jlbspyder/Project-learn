import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, useSession, type User } from '../../api'
import type { Lesson } from '../../lesson-api'
import { ActionForm, ErrorMessage, Field } from '../ui'
import { Dashboard } from './dashboard'
import { LessonLibrary } from './lessons'
import { SyllabusManager } from './syllabus'

export function TeacherHome({ materials = false }: { materials?: boolean }) {
  const [params, setParams] = useSearchParams()
  const tab = materials ? 'materials' : (params.get('tab') ?? 'overview')
  const [editing, setEditing] = useState(false)
  const cache = useQueryClient()
  const session = useSession((s) => s.session)
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () =>
      api<{
        user: User
        classroomCount: number
        lessonCount: number
        pupilCount: number
      }>('/dashboard'),
  })
  const recent = useQuery({
    queryKey: ['lessons', 'recent'],
    queryFn: () => api<Lesson[]>('/lessons'),
    enabled: tab === 'overview',
  })
  const user = dashboard.data?.user ?? session?.user
  return (
    <div className="teacher-workspace">
      <section className="teacher-profile" aria-label="Teacher profile">
        <span className="teacher-avatar" aria-label="Default teacher avatar">
          {user?.displayName.slice(0, 1).toUpperCase() ?? 'T'}
        </span>
        <div>
          <h1>{user?.displayName ?? 'Your teaching workspace'}</h1>
          {user?.designation && <p>{user.designation}</p>}
          {user?.teachingSubjects && <p>{user.teachingSubjects}</p>}
          {dashboard.data && (
            <p className="profile-counts">
              <span>
                {dashboard.data.classroomCount} classroom
                {dashboard.data.classroomCount === 1 ? '' : 's'}
              </span>
              <span>
                {dashboard.data.lessonCount} lesson
                {dashboard.data.lessonCount === 1 ? '' : 's'}
              </span>
              <span>
                {dashboard.data.pupilCount} pupil
                {dashboard.data.pupilCount === 1 ? '' : 's'}
              </span>
            </p>
          )}
        </div>
        <div className="actions">
          <button onClick={() => setEditing(!editing)} aria-expanded={editing}>
            Edit profile
          </button>
          <Link className="primary-link" to="/teacher/lessons/new">
            New lesson
          </Link>
        </div>
      </section>
      <ErrorMessage error={dashboard.error} />
      {dashboard.isError && (
        <button onClick={() => void dashboard.refetch()}>Retry profile</button>
      )}
      {editing && user && (
        <section className="card">
          <h2>Edit profile</h2>
          <ActionForm
            label="Save profile"
            submit={async (data) => {
              const updated = await api<User>(
                '/profile',
                'PATCH',
                Object.fromEntries(data),
              )
              if (session)
                useSession.getState().setSession({ ...session, user: updated })
              await cache.invalidateQueries({ queryKey: ['dashboard'] })
              setEditing(false)
            }}
          >
            <Field
              name="displayName"
              label="Name"
              defaultValue={user.displayName}
            />
            <Field
              name="designation"
              label="Designation"
              required={false}
              defaultValue={user.designation}
            />
            <Field
              name="teachingSubjects"
              label="Teaching subjects"
              required={false}
              maxLength={500}
              defaultValue={user.teachingSubjects}
            />
          </ActionForm>
        </section>
      )}
      <nav className="classroom-tabs" aria-label="Teaching workspace">
        <Link
          to="/teacher"
          aria-current={tab === 'overview' ? 'page' : undefined}
        >
          Overview
        </Link>
        <Link
          to="/teacher/lessons"
          aria-current={tab === 'materials' ? 'page' : undefined}
        >
          Materials
        </Link>
        <Link
          to="/teacher?tab=classes"
          aria-current={tab === 'classes' ? 'page' : undefined}
        >
          Classes
        </Link>
      </nav>
      {tab === 'overview' && (
        <section>
          <h2>Recent teaching activity</h2>
          <p>
            Your private drafts and published lessons, most recently updated
            first.
          </p>
          <ErrorMessage error={recent.error} />
          {recent.isError && (
            <button onClick={() => void recent.refetch()}>
              Retry recent activity
            </button>
          )}
          {recent.data?.length === 0 && (
            <p>
              Your library is ready.{' '}
              <Link to="/teacher/lessons/new">Create your first lesson</Link>{' '}
              with a subject, class level and your teaching material.
            </p>
          )}
          <ul className="recent-lessons">
            {recent.data?.slice(0, 5).map((lesson) => (
              <li key={lesson.id}>
                <Link to={`/teacher/lessons/${lesson.id}/edit`}>
                  {lesson.title}
                </Link>
                <span>
                  {lesson.subject.name} · {lesson.gradeBand} ·{' '}
                  {lesson.status === 'DRAFT' ? 'Draft' : 'Published'}
                </span>
              </li>
            ))}
          </ul>
          <div className="actions">
            <Link to="/teacher/lessons">Open materials</Link>
            <Link to="/teacher?tab=classes">Classrooms & pupil progress</Link>
            <Link to="/teacher/lessons?view=syllabus">Plan a syllabus</Link>
          </div>
        </section>
      )}
      {tab === 'materials' && (
        <>
          <nav className="classroom-tabs" aria-label="Materials sections">
            <button
              aria-current={
                params.get('view') !== 'syllabus' ? 'page' : undefined
              }
              onClick={() => setParams({})}
            >
              Lessons
            </button>
            <button
              aria-current={
                params.get('view') === 'syllabus' ? 'page' : undefined
              }
              onClick={() => setParams({ view: 'syllabus' })}
            >
              Syllabus
            </button>
          </nav>
          {params.get('view') === 'syllabus' ? (
            <SyllabusManager />
          ) : (
            <LessonLibrary embedded />
          )}
        </>
      )}
      {tab === 'classes' && <Dashboard role="TEACHER" classesOnly />}
    </div>
  )
}
