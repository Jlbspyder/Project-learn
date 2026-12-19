import { Fragment, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  FaBookOpen,
  FaUsers,
  FaChartLine,
  FaRegClock,
  FaChevronDown,
} from 'react-icons/fa'
import { api, useSession } from '../../api'
import type {
  ClassroomProgress,
  ProgressRow,
  SessionProgress,
} from '../../progress-api'
import { ErrorMessage, Pagination } from '../ui'

function activityTime(value: string | null) {
  return value
    ? new Date(value).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'No dated activity'
}
function duration(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
export function SessionActivity({
  value,
  mode = 'Learn',
}: {
  value: SessionProgress
  mode?: string
}) {
  if (value.state === 'NONE')
    return <span className="progress-muted">No activity recorded</span>
  if (value.state === 'EXPIRED')
    return <span className="progress-muted">Older activity unavailable</span>
  const m = value.metrics!
  const types = m.activityTypes?.map((a) => (
    <p key={a.type}>
      {a.type.replaceAll('_', ' ')}: {a.activities} activities, {a.attempts}{' '}
      attempts,{' '}
      {a.ungraded
        ? 'ungraded exploration'
        : `${a.firstCorrect} correct first try`}
      , {a.hinted} with hints, {a.retries} retries
    </p>
  ))
  if (!m.attempted)
    return (
      <div className="performance-summary">
        <strong>{value.state === 'OPENED' ? 'Opened' : 'Started'}</strong>
        <small>No answers yet</small>
        {types}
      </div>
    )
  return (
    <div className="performance-summary">
      {types && (
        <details>
          <summary>Activity types</summary>
          {types}
        </details>
      )}
      <strong>{Math.round((m.firstCorrect / m.attempted) * 100)}%</strong>
      <small>
        {m.firstCorrect}/{m.attempted} correct first try
      </small>
      <progress
        value={m.firstCorrect}
        max={m.attempted}
        aria-label={`${mode} correct first try`}
      />
    </div>
  )
}
export function SessionDetails({
  value,
  mode,
}: {
  value: SessionProgress
  mode: string
}) {
  if (!value.metrics)
    return (
      <section>
        <h4>{mode}</h4>
        <p>
          {value.state === 'EXPIRED'
            ? 'Older activity is unavailable.'
            : 'No activity recorded.'}
        </p>
      </section>
    )
  const m = value.metrics
  return (
    <section>
      <h4>{mode}</h4>
      <dl className="performance-details">
        <div>
          <dt>Incorrect first try</dt>
          <dd>{m.firstIncorrect}</dd>
        </div>
        <div>
          <dt>Correct by the end</dt>
          <dd>{m.eventualCorrect}</dd>
        </div>
        <div>
          <dt>Correct after more tries</dt>
          <dd>{m.afterRetryCorrect}</dd>
        </div>
        <div>
          <dt>Activities with hints</dt>
          <dd>{m.hintedActivities}</dd>
        </div>
        <div>
          <dt>Correct after a hint</dt>
          <dd>
            {m.withHintCorrect}
            {m.hintOutcomeUnknown > 0 && (
              <small>Unknown for {m.hintOutcomeUnknown} older answers</small>
            )}
          </dd>
        </div>
        <div>
          <dt>Retries</dt>
          <dd>{m.retries ?? 'Unavailable'}</dd>
        </div>
        <div>
          <dt>Questions finished</dt>
          <dd>
            {m.questionsCompleted}/{m.questions}
          </dd>
        </div>
        <div>
          <dt>Learning rounds finished</dt>
          <dd>
            {m.responsesCompleted}/{m.responses}
          </dd>
        </div>
      </dl>
    </section>
  )
}
function RecordingPosition({
  recordings,
}: {
  recordings: ProgressRow['recordings']
}) {
  if (!recordings.length)
    return <span className="progress-muted">No recording</span>
  return (
    <div className="recording-positions">
      {recordings.map((audio) => (
        <div key={audio.id}>
          {recordings.length > 1 && (
            <small>{audio.name.replace(/\.[^.]+$/, '')}</small>
          )}
          <span>
            {audio.positionMs === null
              ? 'No saved position'
              : `${duration(audio.positionMs)}${audio.durationMs ? ` / ${duration(audio.durationMs)}` : ''}`}
          </span>
          {audio.positionMs !== null && !!audio.durationMs && (
            <progress
              value={Math.min(audio.positionMs, audio.durationMs)}
              max={audio.durationMs}
              aria-label={`${audio.name.replace(/\.[^.]+$/, '')} resume position`}
            />
          )}
          {audio.ended && <small>End reached</small>}
        </div>
      ))}
    </div>
  )
}
export function TeacherProgress({
  classroomId,
  summaryOnly = false,
}: {
  classroomId: string
  summaryOnly?: boolean
}) {
  const userId = useSession((s) => s.session?.user.id)
  const [search, setSearch] = useSearchParams()
  const pupilId = summaryOnly ? '' : (search.get('pupil') ?? '')
  const assignmentId = summaryOnly ? '' : (search.get('lesson') ?? '')
  const pupilPage = summaryOnly
    ? 1
    : Math.max(1, Number(search.get('pupilsPage')) || 1)
  const lessonPage = summaryOnly
    ? 1
    : Math.max(1, Number(search.get('lessonsPage')) || 1)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const query = new URLSearchParams({
    pupilPage: String(pupilPage),
    lessonPage: String(lessonPage),
  })
  if (pupilId) query.set('pupilId', pupilId)
  if (assignmentId) query.set('assignmentId', assignmentId)
  const progress = useQuery({
    queryKey: ['teacher-progress', userId, classroomId, query.toString()],
    queryFn: () =>
      api<ClassroomProgress>(`/classrooms/${classroomId}/progress?${query}`),
    refetchInterval: 30000,
    refetchOnMount: 'always',
  })
  function select(key: string, value: string) {
    const next = new URLSearchParams(search)
    next.set('tab', 'progress')
    if (value) next.set(key, value)
    else next.delete(key)
    setSearch(next, { preventScrollReset: true })
  }
  function reset() {
    const next = new URLSearchParams(search)
    for (const key of ['pupil', 'lesson', 'pupilsPage', 'lessonsPage'])
      next.delete(key)
    next.set('tab', 'progress')
    setSearch(next, { preventScrollReset: true })
  }
  function filterLink(key: string, value: string) {
    const next = new URLSearchParams(search)
    next.delete(key === 'pupil' ? 'lesson' : 'pupil')
    next.set('tab', 'progress')
    next.set(key, value)
    return `?${next}`
  }
  const data = progress.isError ? undefined : progress.data
  const startedIds = new Set(
    data?.rows.filter((r) => r.hasActivity).map((r) => r.pupilId),
  )
  const unavailable = new Set(
    data?.rows
      .filter((r) => !startedIds.has(r.pupilId) && r.historyUnavailable)
      .map((r) => r.pupilId),
  ).size
  const noActivity = Math.max(
    0,
    (data?.pupils.length ?? 0) - startedIds.size - unavailable,
  )
  return (
    <section
      id="progress"
      className="teacher-progress"
      aria-labelledby="progress-title"
    >
      <div className="progress-heading">
        <div>
          <h2 id="progress-title">
            {summaryOnly ? 'Classroom overview' : 'Pupil progress'}
          </h2>
          <p>
            {summaryOnly
              ? 'Your classroom at a glance.'
              : 'See how pupils are getting on.'}
          </p>
        </div>
        <button
          className="progress-text-action"
          disabled={progress.isFetching}
          onClick={() => void progress.refetch()}
        >
          Refresh
        </button>
      </div>
      {progress.isPending && <p role="status">Loading progress…</p>}
      <ErrorMessage error={progress.error} />
      {progress.isError && (
        <button onClick={() => void progress.refetch()}>Retry progress</button>
      )}
      {data && (
        <>
          <div className="progress-stat-cards">
            <div>
              <FaUsers aria-hidden="true" />
              <strong>{data.pupilCount}</strong>
              <span>Enrolled pupils</span>
              <small>Whole classroom</small>
            </div>
            <div>
              <FaBookOpen aria-hidden="true" />
              <strong>{data.lessonCount}</strong>
              <span>Assigned lessons</span>
              <small>Whole classroom</small>
            </div>
            <div>
              <FaChartLine aria-hidden="true" />
              <strong>{startedIds.size}</strong>
              <span>With activity</span>
              <small>Pupils shown</small>
            </div>
            <div>
              <FaRegClock aria-hidden="true" />
              <strong>{noActivity}</strong>
              <span>No activity recorded</span>
              <small>Pupils shown</small>
            </div>
          </div>
          <p className="progress-scope">
            Activity counts cover {data.pupils.length} pupils and{' '}
            {data.lessons.length} lessons shown.
            {unavailable > 0
              ? ` Older history is unavailable for ${unavailable} pupils.`
              : ''}
          </p>
          {!data.pupilCount && (
            <p>
              No pupils yet.{' '}
              <Link to="?tab=pupils#add-pupils">Add or invite pupils</Link> to
              get started.
            </p>
          )}
          {!data.lessonCount && (
            <p>
              No assigned lessons yet.{' '}
              <Link to={`/teacher/lessons/new?classroom=${classroomId}`}>
                Create a lesson
              </Link>{' '}
              and share it with this classroom.
            </p>
          )}
          {summaryOnly ? (
            <Link to="?tab=progress">View pupil progress</Link>
          ) : (
            <>
              {data.pupilCount > 0 && data.lessonCount > 0 && (
                <>
                  <div className="progress-filters">
                    <label>
                      Pupil
                      <select
                        aria-label="Pupil"
                        value={pupilId}
                        onChange={(e) => select('pupil', e.target.value)}
                      >
                        <option value="">All pupils on this page</option>
                        {data.pupils.map((p) => (
                          <option value={p.id} key={p.id}>
                            {p.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Lesson
                      <select
                        aria-label="Lesson"
                        value={assignmentId}
                        onChange={(e) => select('lesson', e.target.value)}
                      >
                        <option value="">All lessons on this page</option>
                        {data.lessons.map((l) => (
                          <option value={l.id} key={l.id}>
                            {l.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    {(pupilId ||
                      assignmentId ||
                      pupilPage > 1 ||
                      lessonPage > 1) && (
                      <button className="progress-text-action" onClick={reset}>
                        Reset filters
                      </button>
                    )}
                  </div>
                  <p className="progress-help">
                    First-try results are practice, not grades.{' '}
                    <a href="#progress-help">About these figures</a>
                  </p>
                  <div className="progress-table-wrap">
                    <table className="progress-table">
                      <caption className="sr-only">
                        Pupil progress in {data.classroom.name}
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Pupil / lesson</th>
                          <th scope="col">Recording position</th>
                          <th scope="col">Learn</th>
                          <th scope="col">Practice</th>
                          <th scope="col">Questions attempted</th>
                          <th scope="col">Last activity</th>
                          <th scope="col">
                            <span className="sr-only">Details</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.rows.map((row) => {
                          const key = `${row.pupilId}-${row.assignmentId}`
                          const pupil = data.pupils.find(
                            (p) => p.id === row.pupilId,
                          )!
                          const lesson = data.lessons.find(
                            (l) => l.id === row.assignmentId,
                          )!
                          const attempted =
                            (row.learn.metrics?.attempted ?? 0) +
                            (row.practice.metrics?.attempted ?? 0)
                          const older =
                            row.learn.state === 'EXPIRED' ||
                            row.practice.state === 'EXPIRED'
                          const open = expanded.has(key)
                          return (
                            <Fragment key={key}>
                              <tr className="progress-pupil-row">
                                <td
                                  className="progress-identity"
                                  data-label="Pupil / lesson"
                                >
                                  <div className="progress-pupil-name">
                                    <span
                                      className="pupil-avatar"
                                      aria-hidden="true"
                                    >
                                      {pupil.displayName
                                        .slice(0, 1)
                                        .toUpperCase()}
                                    </span>
                                    <div>
                                      <Link to={filterLink('pupil', pupil.id)}>
                                        {pupil.displayName}
                                      </Link>
                                      <small>{lesson.subject}</small>
                                    </div>
                                  </div>
                                  <Link
                                    className="progress-lesson-name"
                                    to={filterLink('lesson', lesson.id)}
                                  >
                                    {lesson.title}
                                  </Link>
                                </td>
                                <td
                                  className="progress-recording-cell"
                                  data-label="Recording position"
                                >
                                  <RecordingPosition
                                    recordings={row.recordings}
                                  />
                                </td>
                                <td
                                  className="progress-learn-cell"
                                  data-label="Learn accuracy"
                                >
                                  <SessionActivity
                                    value={row.learn}
                                    mode="Learn"
                                  />
                                </td>
                                <td
                                  className="progress-practice-cell"
                                  data-label="Practice accuracy"
                                >
                                  <SessionActivity
                                    value={row.practice}
                                    mode="Practice"
                                  />
                                </td>
                                <td
                                  className="progress-question-cell"
                                  data-label="Questions attempted"
                                >
                                  <strong>
                                    {older && !attempted
                                      ? 'Unavailable'
                                      : attempted}
                                  </strong>
                                  {older && attempted > 0 && (
                                    <small>
                                      Recorded; older answers unavailable
                                    </small>
                                  )}
                                </td>
                                <td
                                  className="progress-date-cell"
                                  data-label="Last activity"
                                >
                                  {activityTime(row.lastActivityAt)}
                                </td>
                                <td className="progress-detail-cell">
                                  <button
                                    className="progress-text-action"
                                    aria-expanded={open}
                                    aria-controls={`detail-${key}`}
                                    onClick={() =>
                                      setExpanded((previous) => {
                                        const next = new Set(previous)
                                        if (next.has(key)) next.delete(key)
                                        else next.add(key)
                                        return next
                                      })
                                    }
                                  >
                                    {open ? 'Hide details' : 'View details'}{' '}
                                    <FaChevronDown aria-hidden="true" />
                                  </button>
                                </td>
                              </tr>
                              {open && (
                                <tr
                                  className="progress-expanded-row"
                                  id={`detail-${key}`}
                                >
                                  <td colSpan={7}>
                                    <div className="progress-details-grid">
                                      <SessionDetails
                                        value={row.learn}
                                        mode="Learn"
                                      />
                                      <SessionDetails
                                        value={row.practice}
                                        mode="Practice"
                                      />
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {!data.rows.length && (
                    <p>
                      No records on this page. Use Previous or reset the
                      filters.
                    </p>
                  )}
                  {!pupilId && (data.hasMorePupils || pupilPage > 1) && (
                    <div className="progress-pagination">
                      <span>Pupils</span>
                      <Pagination
                        page={pupilPage}
                        setPage={(p) => select('pupilsPage', String(p))}
                        hasNext={data.hasMorePupils}
                      />
                    </div>
                  )}
                  {!assignmentId && (data.hasMoreLessons || lessonPage > 1) && (
                    <div className="progress-pagination">
                      <span>Lessons</span>
                      <Pagination
                        page={lessonPage}
                        setPage={(p) => select('lessonsPage', String(p))}
                        hasNext={data.hasMoreLessons}
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}
          <details id="progress-help" className="progress-definitions">
            <summary>About these figures</summary>
            <p>
              Learn and Practice show the current seven-day sessions only. Older
              answers and dates may be unavailable. Accuracy means correct first
              answers divided by questions attempted; a first answer may include
              a hint. Each activity is counted once, even after retries. These
              figures are not grades or proof of mastery.
            </p>
            <p>
              Recording position is where the pupil can resume, not how much
              they heard or understood. “End reached” is the player’s saved
              marker. A finished question or learning round is not a finished
              lesson. No recorded activity means none in the available records.
            </p>
          </details>
        </>
      )}
    </section>
  )
}
