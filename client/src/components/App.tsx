import { useLayoutEffect, useRef, useState } from 'react'
import { FaBars, FaTimes } from 'react-icons/fa'
import {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSession } from '../api'
import { AccountMenu } from './AccountMenu'
import { Welcome } from './Welcome'
import { SessionLoader } from './SessionLoader'
import { AuthPage, Protected } from './features/auth'
import { Dashboard } from './features/dashboard'
import { ClassroomPage } from './features/classroom'
import { LessonEditor, PupilLesson } from './features/lessons'
import { TeacherHome } from './features/teacher-home'
import { LessonReader, MaterialReader } from './features/reader'
import { ProcessingWorkspace } from './features/processing'
import { TutorWorkspace } from './features/tutor'
import { LessonWorkflow } from './features/lesson-workflow'
import { JoinClassroom } from './features/join-classroom'
import { PublicDemo } from './features/public-demo'
import '../App.css'
function Shell() {
  const location = useLocation()
  const main = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const animation = main.current?.animate?.(
      [
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 200, easing: 'ease-out' },
    )
    return () => animation?.cancel()
  }, [location.key])
  const { session } = useSession()
  const [menuPath, setMenuPath] = useState<string | null>(null)
  const menuOpen = menuPath === location.pathname
  const home = session?.user.role === 'TEACHER' ? '/teacher' : '/pupil'
  return (
    <>
      <header className={session && menuOpen ? 'navigation-open' : ''}>
        <Link className="brand" to="/" aria-label="Learn home">
          <mark>LEARN</mark>
          <span>Teach | Listen | Understand</span>
        </Link>
        <AccountMenu />
        {session && (
          <>
            <button
              className="mobile-menu-toggle"
              aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={menuOpen}
              aria-controls="main-navigation"
              onClick={() => setMenuPath(menuOpen ? null : location.pathname)}
            >
              {menuOpen ? (
                <FaTimes aria-hidden="true" />
              ) : (
                <FaBars aria-hidden="true" />
              )}
            </button>
            <nav
              id="main-navigation"
              aria-label="Main"
              className={menuOpen ? 'mobile-menu-open' : ''}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('a'))
                  setMenuPath(null)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setMenuPath(null)
                  document
                    .querySelector<HTMLButtonElement>('.mobile-menu-toggle')
                    ?.focus()
                }
              }}
            >
              <NavLink to={home} end>
                Dashboard
              </NavLink>
              {session.user.role === 'TEACHER' && (
                <>
                  <NavLink to="/teacher/lessons">Lessons</NavLink>
                </>
              )}
            </nav>
          </>
        )}
      </header>
      {session && menuOpen && (
        <button
          className="mobile-menu-backdrop"
          aria-label="Close navigation backdrop"
          tabIndex={-1}
          onClick={() => setMenuPath(null)}
        />
      )}
      <main ref={main}>
        {session?.user.isGuest &&
          !['/', '/login', '/register'].includes(location.pathname) && (
            <p>
              Guest workspace. <Link to="/register">Create an account</Link> to
              keep access to your work.
            </p>
          )}
        <Routes>
          <Route path="/" element={<Welcome />} />
          <Route
            path="/demo/:role"
            element={<PublicDemo key={location.pathname} />}
          />
          <Route path="/join" element={<JoinClassroom />} />
          <Route
            path="/pupil/tutor/:sessionId"
            element={
              <Protected role="PUPIL">
                <TutorWorkspace key={location.pathname} />
              </Protected>
            }
          />
          <Route
            path="/materials/:id"
            element={
              session ? (
                <MaterialReader key={location.pathname} />
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/teacher/lessons/:id/review"
            element={
              <Protected role="TEACHER">
                <ProcessingWorkspace key={location.pathname} />
              </Protected>
            }
          />
          <Route
            path="/teacher/lessons/:id/read"
            element={
              <Protected role="TEACHER">
                <LessonReader key={location.pathname} />
              </Protected>
            }
          />
          <Route
            path="/teacher/lessons/new"
            element={
              <Protected role="TEACHER">
                <LessonWorkflow key="new-lesson" />
              </Protected>
            }
          />
          <Route
            path="/teacher/lessons"
            element={
              <Protected role="TEACHER">
                <TeacherHome key="lesson-library" materials />
              </Protected>
            }
          />
          <Route
            path="/teacher/lessons/:id/edit"
            element={
              <Protected role="TEACHER">
                <LessonWorkflow key={location.pathname} />
              </Protected>
            }
          />
          <Route
            path="/teacher/lessons/:id/advanced"
            element={
              <Protected role="TEACHER">
                <LessonEditor key={location.pathname} />
              </Protected>
            }
          />
          <Route
            path="/pupil/lessons/:id"
            element={
              <Protected role="PUPIL">
                <PupilLesson key={location.pathname} />
              </Protected>
            }
          />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/register" element={<AuthPage register />} />
          <Route
            path="/teacher"
            element={
              <Protected role="TEACHER">
                <TeacherHome />
              </Protected>
            }
          />
          <Route
            path="/teacher/subjects"
            element={
              <Protected role="TEACHER">
                <Navigate to="/teacher/lessons?subjects=manage" replace />
              </Protected>
            }
          />
          <Route
            path="/teacher/subjects/new"
            element={
              <Protected role="TEACHER">
                <Navigate to="/teacher/lessons?subjects=manage" replace />
              </Protected>
            }
          />
          <Route
            path="/teacher/classrooms/:id"
            element={
              <Protected role="TEACHER">
                <ClassroomPage key={location.pathname} role="TEACHER" />
              </Protected>
            }
          />
          <Route
            path="/pupil"
            element={
              <Protected role="PUPIL">
                <Dashboard role="PUPIL" />
              </Protected>
            }
          />
          <Route
            path="/pupil/classrooms/:id"
            element={
              <Protected role="PUPIL">
                <ClassroomPage key={location.pathname} role="PUPIL" />
              </Protected>
            }
          />
          <Route
            path="*"
            element={<Navigate to={session ? home : '/'} replace />}
          />
        </Routes>
      </main>
      <footer>
        Copyright © {new Date().getFullYear()} Learn, INC. All rights reserved.
      </footer>
    </>
  )
}
export default function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  )
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionLoader>
          <Shell />
        </SessionLoader>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
