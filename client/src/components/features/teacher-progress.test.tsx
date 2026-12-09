// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import {
  SessionActivity,
  SessionDetails,
  TeacherProgress,
} from './teacher-progress'
import { ClassroomPage } from './classroom'
import type { ClassroomProgress, SessionProgress } from '../../progress-api'

const practice: SessionProgress = {
  state: 'STARTED',
  lastActivityAt: '2026-12-08T10:00:00Z',
  metrics: {
    responses: 1,
    responsesCompleted: 1,
    questions: 1,
    questionsCompleted: 1,
    attempted: 1,
    firstCorrect: 0,
    firstIncorrect: 1,
    eventualCorrect: 1,
    afterRetryCorrect: 1,
    withHintCorrect: 1,
    hintOutcomeUnknown: 0,
    hintedActivities: 1,
    retries: 1,
  },
}
const fixture: ClassroomProgress = {
  classroom: { id: 'classroom', name: 'Primary 3A' },
  pupilCount: 30,
  lessonCount: 12,
  pupils: [{ id: 'alex', displayName: 'Alex' }],
  lessons: [
    {
      id: 'plants',
      title: 'Parts of a Plant',
      subject: 'Science',
      assignedAt: '2026-12-08T09:00:00Z',
    },
  ],
  hasMorePupils: true,
  hasMoreLessons: true,
  rows: [
    {
      pupilId: 'alex',
      assignmentId: 'plants',
      hasActivity: true,
      historyUnavailable: false,
      lastActivityAt: '2026-12-08T10:00:00Z',
      learn: { state: 'NONE', lastActivityAt: null, metrics: null },
      practice,
      recordings: [
        {
          id: 'audio',
          name: 'Plants.mp3',
          durationMs: 62000,
          positionMs: 31000,
          ended: false,
          lastActivityAt: '2026-12-08T10:00:00Z',
        },
      ],
    },
  ],
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
function setup(path: string, classroom = false, data = fixture) {
  const fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.includes('/progress?')
        ? data
        : url === '/api/classrooms/classroom'
          ? { id: 'classroom', name: 'Primary 3A', gradeBand: '3' }
          : [],
  }))
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/teacher/classrooms/:id"
            element={
              classroom ? (
                <ClassroomPage role="TEACHER" />
              ) : (
                <TeacherProgress classroomId="classroom" />
              )
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return fetchMock
}
it('shows unavailable history rather than a zero accuracy', () => {
  render(
    <SessionActivity
      value={{ state: 'EXPIRED', lastActivityAt: null, metrics: null }}
    />,
  )
  expect(screen.getByText('Older activity unavailable')).toBeVisible()
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  expect(screen.queryByText('0%')).not.toBeInTheDocument()
})
it('shows a percentage with its denominator and leaves assistance in details', () => {
  render(<SessionActivity value={practice} mode="Practice" />)
  expect(screen.getByText('0%')).toBeVisible()
  expect(screen.getByText('0/1 correct first try')).toBeVisible()
  expect(
    screen.getByRole('progressbar', { name: 'Practice correct first try' }),
  ).toHaveAttribute('max', '1')
  expect(screen.queryByText('Correct after a hint')).not.toBeInTheDocument()
})
it('preserves unknown legacy details without treating them as zero', () => {
  render(
    <SessionDetails
      mode="Practice"
      value={{
        ...practice,
        metrics: { ...practice.metrics!, retries: null, hintOutcomeUnknown: 1 },
      }}
    />,
  )
  expect(screen.getByText('Unavailable')).toBeVisible()
  expect(screen.getByText('Unknown for 1 older answers')).toBeVisible()
})
it('distinguishes whole-class totals, exposes details on demand and preserves filter reset and pagination', async () => {
  const requests = setup('/teacher/classrooms/classroom?tab=progress')
  expect(await screen.findByRole('link', { name: 'Alex' })).toBeVisible()
  expect(
    within(screen.getByLabelText('Lesson', { exact: true })).getByRole(
      'option',
      { name: 'Parts of a Plant' },
    ),
  ).toHaveTextContent('Parts of a Plant')
  expect(
    screen.getByText('Activity counts cover 1 pupils and 1 lessons shown.'),
  ).toBeVisible()
  expect(screen.getAllByText('Whole classroom')).toHaveLength(2)
  expect(screen.queryByText('Correct by the end')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'View details' }))
  expect(screen.getByRole('button', { name: 'Hide details' })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  expect(screen.getByText('Correct by the end')).toBeVisible()
  const hintRow = screen.getByText('Correct after a hint').closest('div')!
  expect(within(hintRow).getByText('1')).toBeVisible()
  fireEvent.change(screen.getByLabelText('Pupil', { exact: true }), {
    target: { value: 'alex' },
  })
  expect(
    await screen.findByRole('button', { name: 'Reset filters' }),
  ).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }))
  expect(screen.getByLabelText('Pupil', { exact: true })).toHaveValue('')
  const paging = screen.getAllByRole('navigation', { name: 'Pagination' })
  fireEvent.click(within(paging[0]).getByRole('button', { name: 'Next' }))
  await vi.waitFor(() =>
    expect(
      requests.mock.calls.some(([url]) => url.includes('pupilPage=2')),
    ).toBe(true),
  )
})
it('keeps classroom functions in their tabs and supports a direct Progress deep link', async () => {
  setup('/teacher/classrooms/classroom#progress', true)
  expect(
    await screen.findByRole('heading', { name: 'Pupil progress' }),
  ).toBeVisible()
  const tabs = screen.getByRole('navigation', { name: 'Classroom sections' })
  expect(within(tabs).getByRole('link', { name: 'Progress' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  expect(screen.getByText('Grade / age band: 3')).toBeVisible()
  expect(screen.getByLabelText('Existing pupil email')).not.toBeVisible()
  fireEvent.click(within(tabs).getByRole('link', { name: 'Pupils' }))
  expect(
    await screen.findByRole('heading', { name: 'Enrolled pupils' }),
  ).toBeVisible()
  expect(screen.getByLabelText('Existing pupil email')).toBeVisible()
  expect(
    screen.queryByRole('heading', { name: 'Pupil progress' }),
  ).not.toBeInTheDocument()
  fireEvent.click(within(tabs).getByRole('link', { name: 'Lessons' }))
  expect(
    await screen.findByRole('heading', { name: 'Classroom lessons' }),
  ).toBeVisible()
  fireEvent.click(within(tabs).getByRole('link', { name: 'Overview' }))
  expect(
    await screen.findByRole('heading', { name: 'Classroom overview' }),
  ).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
it('offers appropriate next steps in an empty classroom', async () => {
  setup('/teacher/classrooms/classroom?tab=progress', false, {
    ...fixture,
    pupils: [],
    lessons: [],
    rows: [],
    pupilCount: 0,
    lessonCount: 0,
    hasMorePupils: false,
    hasMoreLessons: false,
  })
  expect(
    await screen.findByRole('link', { name: 'Add or invite pupils' }),
  ).toHaveAttribute(
    'href',
    '/teacher/classrooms/classroom?tab=pupils#add-pupils',
  )
  expect(screen.getByRole('link', { name: 'Create a lesson' })).toBeVisible()
})
