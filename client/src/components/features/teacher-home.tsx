import { useState } from 'react'
import { FaRegEdit } from 'react-icons/fa'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, useSession, type User } from '../../api'
import type { Lesson } from '../../lesson-api'
import { ActionForm, ErrorMessage, Field } from '../ui'
import { Dashboard } from './dashboard'
import { LessonLibrary } from './lessons'
import { SyllabusManager } from './syllabus'
import { TeacherAvatar } from '../TeacherAvatar'
import { ProfilePictureEditor } from '../ProfilePictureEditor'

export function TeacherHome({ materials = false }: { materials?: boolean }) {
  const [params] = useSearchParams()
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
  const teachingSubjects = user?.teachingSubjects
    ?.split(/[,;·•]+/)
    .map((subject) => subject.trim().replace(/^and\s+/i, ''))
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="teacher-workspace">
      <section className="teacher-profile" aria-label="Teacher profile">
        <TeacherAvatar
          name={user?.displayName ?? 'Teacher'}
          url={user?.avatarUrl}
        />
        <div>
          <h1>{user?.displayName ?? 'Your teaching workspace'}</h1>
          {user?.designation && <p>{user.designation}</p>}
          {teachingSubjects && <p>{teachingSubjects}</p>}
          <div className="actions">
            <button
              onClick={() => setEditing(!editing)}
              aria-expanded={editing}
            >
              <FaRegEdit aria-hidden="true" />
              Edit
            </button>
          </div>
        </div>
      </section>
      {dashboard.data && (
        <div className="profile-counts">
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
        </div>
      )}
      <ErrorMessage error={dashboard.error} />
      {dashboard.isError && (
        <button onClick={() => void dashboard.refetch()}>Retry profile</button>
      )}
      {editing && user && (
        <section className="card teacher-profile-editor">
          <div className="profile-edit-content">
            <h2>Edit profile</h2>
            <ProfilePictureEditor />
            <ActionForm
              label="Save profile"
              submit={async (data) => {
                const updated = await api<User>(
                  '/profile',
                  'PATCH',
                  Object.fromEntries(data),
                )
                if (session)
                  useSession
                    .getState()
                    .setSession({ ...session, user: updated })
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
          </div>
          <aside
            className="profile-edit-intro"
            aria-label="About your teacher profile"
          >
            <div>
              <p className="profile-intro-kicker">
                A familiar face for every lesson
              </p>
              <h3>Let your pupils get to know you.</h3>
              <p>
                Your profile brings a personal touch to the lessons you share.
                Add your name, what you teach, and a picture that feels like
                you.
              </p>
            </div>
            <div className="profile-intro-details">
              <h4>Your picture, your choice</h4>
              <p>
                Keep your photo, try a caricature, or create a 3D character. You
                choose which one appears on your profile.
              </p>
              <h4>A little introduction goes a long way</h4>
              <p>
                Your designation and teaching subjects help pupils recognise
                their teacher and the subjects they learn with you.
              </p>
            </div>
            <p className="profile-intro-footer">
              Teach with personality. Make learning feel familiar.
            </p>
          </aside>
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
          {params.get('view') === 'syllabus' && (
            <Link to="/teacher/lessons">Back to materials</Link>
          )}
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
