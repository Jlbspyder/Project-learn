import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, allPages, type Subject, type Classroom } from '../../api'
import {
  type Lesson,
  type Assignment,
  type AssignedLesson,
  uploadAsset,
  audioDuration,
} from '../../lesson-api'
import { ActionForm, ErrorMessage, Field, Pagination } from '../ui'
import { TutorLaunch } from './tutor'
import { Recorder } from '../Recorder'
import { AudioPlayer } from '../AudioPlayer'
import { NewLessonButton } from '../NewLessonButton'
import { fileTitle } from '../../file-title'
import { SubjectTools } from '../SubjectTools'

function LessonFields({
  lesson,
  subjects,
  initialTitle,
}: {
  lesson?: Lesson
  subjects: Subject[]
  initialTitle?: string
}) {
  return (
    <>
      <label>
        Subject
        <select
          name="subjectId"
          required
          defaultValue={lesson?.subjectId ?? ''}
        >
          <option value="" disabled>
            Select a subject
          </option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </select>
      </label>
      <Field
        name="title"
        label="Lesson title"
        defaultValue={lesson?.title ?? initialTitle}
      />
      <Field
        name="gradeBand"
        label="Grade / age band"
        defaultValue={lesson?.gradeBand}
      />
      <label>
        Description
        <textarea
          name="description"
          maxLength={4000}
          defaultValue={lesson?.description}
        />
      </label>
      <label>
        Manual practice questions
        <textarea
          name="questions"
          rows={4}
          maxLength={50000}
          defaultValue={lesson?.manualQuestions
            .map(
              (q) =>
                `${q.prompt}${q.expectedAnswer ? ` | ${q.expectedAnswer}` : ''}`,
            )
            .join('\n')}
        />
      </label>
      <p>
        Questions are ungraded prompts in this phase. Expected answers stay
        private to you.
      </p>
    </>
  )
}
const readLesson = (data: FormData, existing?: Lesson) => ({
  subjectId: data.get('subjectId'),
  title: data.get('title'),
  gradeBand: data.get('gradeBand'),
  description: data.get('description'),
  objectives: existing?.objectives ?? [],
  notes: existing?.notes ?? '',
  tutoringInstructions: existing?.tutoringInstructions ?? '',
  manualQuestions: String(data.get('questions') ?? '')
    .split('\n')
    .filter((s) => s.trim())
    .map((line) => {
      const [prompt, ...answer] = line.split('|')
      return { prompt: prompt.trim(), expectedAnswer: answer.join('|').trim() }
    }),
})

export function LessonLibrary({
  createOnly = false,
  embedded = false,
}: {
  createOnly?: boolean
  embedded?: boolean
}) {
  const cache = useQueryClient()
  const [params] = useSearchParams()
  const [file, setFile] = useState<File | null>(null)
  const savedDraftId = useRef<string | null>(null)
  const [uploadPercent, setUploadPercent] = useState<number | null>(null)
  const navigate = useNavigate(),
    [page, setPage] = useState(1),
    [subjectId, setSubjectId] = useState('')
  const [search, setSearch] = useState('')
  const [grade, setGrade] = useState('')
  const [deleteError, setDeleteError] = useState<unknown>(null)
  const [deleting, setDeleting] = useState(false)
  const subjects = useQuery({
    queryKey: ['subjects', 'select'],
    queryFn: () => allPages<Subject>('/subjects'),
  })
  const lessons = useQuery({
    enabled: !createOnly,
    queryKey: ['lessons', subjectId, page, search, grade],
    queryFn: () =>
      api<Lesson[]>(
        `/lessons?page=${page}${subjectId ? `&subjectId=${subjectId}` : ''}&search=${encodeURIComponent(search)}&grade=${encodeURIComponent(grade)}`,
      ),
  })
  return (
    <>
      {createOnly && <Link to="/teacher/lessons">Back to lesson library</Link>}
      {embedded ? (
        <h2>My teaching materials</h2>
      ) : (
        <h1>
          {createOnly ? (
            <>
              Create a <mark>new lesson</mark>
            </>
          ) : (
            <>
              Your <mark>lesson library</mark>
            </>
          )}
        </h1>
      )}
      {!embedded && (
        <p>
          Record your voice. Share your knowledge. Keep every classroom
          learning.
        </p>
      )}
      <ErrorMessage error={subjects.error || lessons.error} />
      <ErrorMessage error={deleteError} />
      {(subjects.isError || lessons.isError) && (
        <button
          onClick={() => {
            void subjects.refetch()
            void lessons.refetch()
          }}
        >
          Retry
        </button>
      )}
      {!createOnly && (
        <div className="lesson-library-actions">
          <NewLessonButton subjectId={subjectId} />
        </div>
      )}
      <div
        className={
          createOnly ? 'lesson-create-layout' : 'lesson-library-layout'
        }
      >
        {!createOnly && (
          <>
            <section className="card">
              <h2>Saved lessons</h2>
              <div className="library-filters">
                <label>
                  Search lessons
                  <input
                    type="search"
                    maxLength={120}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value)
                      setPage(1)
                    }}
                  />
                </label>
                <label>
                  Class level
                  <select
                    value={grade}
                    onChange={(e) => {
                      setGrade(e.target.value)
                      setPage(1)
                    }}
                  >
                    <option value="">All class levels</option>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n}>Primary {n}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Filter by subject
                  <select
                    value={subjectId}
                    onChange={(e) => {
                      setSubjectId(e.target.value)
                      setPage(1)
                    }}
                  >
                    <option value="">All subjects</option>
                    {subjects.data?.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {lessons.isPending && <p role="status">Loading lessons…</p>}
              {lessons.data?.length === 0 && (
                <p>
                  {search || grade || subjectId
                    ? 'No matching lessons. Try changing your filters.'
                    : 'No lessons yet. Save your first draft.'}
                </p>
              )}
              <ul className="library-lessons">
                {lessons.data?.map((lesson) => (
                  <li key={lesson.id}>
                    <span className="material-icon" aria-hidden="true">
                      ▤
                    </span>
                    <div className="library-lesson-title">
                      <Link to={`/teacher/lessons/${lesson.id}/read`}>
                        {lesson.title}
                      </Link>
                      <Link to={`/teacher/lessons/${lesson.id}/edit`}>
                        Edit
                      </Link>
                    </div>
                    <p>
                      {lesson.subject.name} · {lesson.gradeBand} ·{' '}
                      {lesson.status === 'DRAFT'
                        ? 'Draft'
                        : 'Published; draft can be revised'}
                    </p>
                    <p>
                      {[
                        ...(lesson.materialTypes ?? []),
                        ...(lesson.notes ? ['Written lesson'] : []),
                      ].join(' · ') || 'No material yet'}
                    </p>
                    <Link to={`/teacher/lessons/${lesson.id}/edit`}>
                      Open lesson
                    </Link>
                    <button
                      disabled={deleting}
                      onClick={async () => {
                        if (
                          !window.confirm(
                            `Delete “${lesson.title}” from your library? Existing classroom assignments and published recordings will be kept.`,
                          )
                        )
                          return
                        setDeleting(true)
                        setDeleteError(null)
                        try {
                          await api(`/lessons/${lesson.id}`, 'DELETE')
                          await cache.invalidateQueries({
                            queryKey: ['lessons'],
                          })
                          await cache.invalidateQueries({
                            queryKey: ['dashboard'],
                          })
                        } catch (error) {
                          setDeleteError(error)
                        } finally {
                          setDeleting(false)
                        }
                      }}
                    >
                      Delete {lesson.title}
                    </button>
                  </li>
                ))}
              </ul>
              <Pagination
                page={page}
                setPage={setPage}
                hasNext={lessons.data?.length === 50}
              />
            </section>
            {subjects.data && (
              <section className="card subject-management">
                <SubjectTools
                  subjects={subjects.data}
                  selectedId={subjectId}
                  select={(id) => {
                    setSubjectId(id)
                    setPage(1)
                  }}
                  open={params.get('subjects') === 'manage'}
                />
              </section>
            )}
          </>
        )}
        {createOnly && (
          <section className="card" id="new-lesson">
            <h2>Create lesson</h2>
            <p>
              {file ? (
                <>
                  Selected file: <strong>{file.name}</strong>. Add the subject
                  and grade below, then save and upload.
                </>
              ) : (
                <>
                  Save a text draft, or select a file below to upload with your
                  new lesson.
                </>
              )}
            </p>
            {!file && (
              <label>
                Select a file for this lesson
                <input
                  type="file"
                  accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.pdf,.doc,.docx,.png,.jpg,.jpeg,.txt"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </label>
            )}
            {uploadPercent !== null && (
              <p role="status">Uploading selected file: {uploadPercent}%</p>
            )}
            {subjects.data?.length === 0 ? (
              <p>
                <Link to="/teacher/subjects">Create a subject first</Link>.
              </p>
            ) : (
              subjects.data && (
                <ActionForm
                  label={
                    file
                      ? 'Save draft & upload selected file'
                      : 'Save new draft'
                  }
                  submit={async (data) => {
                    if (!savedDraftId.current) {
                      const lesson = await api<Lesson>(
                        '/lessons',
                        'POST',
                        readLesson(data),
                      )
                      savedDraftId.current = lesson.id
                    } else {
                      const current = await api<Lesson>(
                        `/lessons/${savedDraftId.current}`,
                      )
                      await api(`/lessons/${current.id}`, 'PATCH', {
                        ...readLesson(data, current),
                        revision: current.revision,
                      })
                    }
                    const lessonId = savedDraftId.current
                    try {
                      if (file) {
                        setUploadPercent(0)
                        const duration = /\.(wav|mp3|webm|ogg|m4a|mp4)$/i.test(
                          file.name,
                        )
                          ? await audioDuration(file)
                          : undefined
                        await uploadAsset(
                          lessonId,
                          file,
                          file.name,
                          duration,
                          setUploadPercent,
                        )
                      }
                      setFile(null)
                      await cache.invalidateQueries({ queryKey: ['lessons'] })
                      navigate(
                        `/teacher/lessons/${lessonId}/${file ? 'read' : 'edit'}`,
                      )
                    } finally {
                      setUploadPercent(null)
                    }
                  }}
                >
                  <LessonFields
                    subjects={subjects.data}
                    initialTitle={file?.name.replace(/\.[^.]+$/, '')}
                  />
                </ActionForm>
              )
            )}
          </section>
        )}
      </div>
    </>
  )
}

export function LessonEditor() {
  const { id } = useParams(),
    cache = useQueryClient()
  const [busy, setBusy] = useState(false),
    [percent, setPercent] = useState(0),
    [error, setError] = useState<unknown>(null),
    [message, setMessage] = useState('')
  const lesson = useQuery({
    queryKey: ['lesson', id],
    queryFn: () => api<Lesson>(`/lessons/${id}`),
  })
  const subjects = useQuery({
    queryKey: ['subjects', 'select'],
    queryFn: () => api<Subject[]>('/subjects'),
  })
  const classrooms = useQuery({
    queryKey: ['classrooms', 'select'],
    queryFn: () => api<Classroom[]>('/classrooms'),
  })
  const [file, setFile] = useState<File | null>(null)
  async function refresh() {
    await cache.invalidateQueries({ queryKey: ['lesson', id] })
    await cache.invalidateQueries({ queryKey: ['lessons'] })
  }
  async function upload(blob: Blob, name: string, durationMs?: number) {
    setBusy(true)
    setPercent(0)
    setError(null)
    setMessage('')
    try {
      const duration =
        durationMs ??
        (blob.type.startsWith('audio/') ||
        /\.(wav|mp3|webm|ogg|m4a|mp4)$/i.test(name)
          ? await audioDuration(blob)
          : undefined)
      await uploadAsset(id!, blob, name, duration, setPercent)
      await refresh()
      setMessage('Original file saved privately.')
      setFile(null)
    } catch (cause) {
      setError(cause)
      throw cause
    } finally {
      setBusy(false)
    }
  }
  const value = lesson.data
  return (
    <>
      <Link to="/teacher/lessons">Back to lesson library</Link>
      <p>
        <Link className="primary-link" to={`/teacher/lessons/${id}/read`}>
          Read lesson & view uploaded files
        </Link>
      </p>
      <ErrorMessage
        error={error || lesson.error || subjects.error || classrooms.error}
      />
      {(lesson.isError || subjects.isError || classrooms.isError) && (
        <button
          onClick={() => {
            void lesson.refetch()
            void subjects.refetch()
            void classrooms.refetch()
          }}
        >
          Retry
        </button>
      )}
      {lesson.isPending && <p role="status">Loading lesson…</p>}
      {value && (
        <div className="lesson-editor-layout">
          <h1>
            <mark>{value.title}</mark>
          </h1>
          <p>
            Private working draft ·{' '}
            {value.versions.length
              ? `Latest published version ${value.versions[0].version}`
              : 'Not published'}
          </p>
          <div className="lesson-library-layout">
            <section className="card">
              <h2>Edit draft</h2>
              {subjects.data && (
                <ActionForm
                  key={value.revision}
                  label="Save draft"
                  submit={async (data) => {
                    await api(`/lessons/${id}`, 'PATCH', {
                      ...readLesson(data, value),
                      revision: value.revision,
                    })
                    await refresh()
                  }}
                >
                  <LessonFields lesson={value} subjects={subjects.data} />
                </ActionForm>
              )}
            </section>
            <section className="card">
              <h2>Recordings & materials</h2>
              <p>
                Save your text changes before adding files. Uploads keep the
                original bytes.
              </p>
              <Recorder busy={busy} upload={upload} />
              <hr />
              <label>
                Upload audio or supporting material
                <input
                  type="file"
                  disabled={busy}
                  accept="audio/webm,audio/ogg,audio/wav,audio/mpeg,audio/mp4,.m4a,.mp3,.wav,.ogg,.webm,.pdf,.doc,.docx,.png,.jpg,.jpeg,.txt"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <p>
                Audio, PDF, Word (.doc/.docx), PNG, JPEG or plain text. Default
                limit: 50 MB per file. Use lesson preparation to extract and
                review text from your saved materials before sharing.
              </p>
              <button
                disabled={!file || busy}
                onClick={() => {
                  if (file) void upload(file, file.name).catch(() => {})
                }}
              >
                Upload selected file
              </button>
              {busy && (
                <p role="status">
                  Uploading: {percent}%{' '}
                  {percent === 100 ? '· Saving file…' : ''}
                </p>
              )}
              {message && <p role="status">{message}</p>}
              {value.assets.length === 0 && <p>No files saved yet.</p>}
              {value.assets.map((asset) => (
                <div key={asset.id} className="asset">
                  {asset.kind === 'AUDIO' ? (
                    <AudioPlayer asset={asset} />
                  ) : (
                    <>
                      <p>
                        <Link to={`/materials/${asset.id}`}>
                          {fileTitle(asset.originalName)}
                        </Link>
                      </p>
                      {asset.extractionStatus === 'TEACHER_TEXT_REQUIRED' && (
                        <p>Add a written text alternative in lesson notes.</p>
                      )}
                      {asset.extractedText && (
                        <p>Open this file to read the document.</p>
                      )}
                    </>
                  )}
                  <button
                    disabled={busy}
                    onClick={async () => {
                      try {
                        await api(`/lessons/${id}/assets/${asset.id}`, 'DELETE')
                        await refresh()
                      } catch (cause) {
                        setError(cause)
                      }
                    }}
                  >
                    Remove {asset.originalName} from draft
                  </button>
                </div>
              ))}
            </section>
          </div>
          <section className="card">
            <h2>Publish & assign</h2>
            <p>
              <Link to={`/teacher/lessons/${id}/review`}>
                Process lesson & review transcripts and questions
              </Link>
            </p>
            <p>
              Publishing snapshots the saved draft. Existing assignments keep
              their original version. Preview the audio and text above before
              publishing.
            </p>
            <ActionForm
              label="Publish saved draft"
              submit={async () => {
                await api(`/lessons/${id}/publish`, 'POST', {
                  revision: value.revision,
                })
                await refresh()
              }}
            >
              <p>Unsaved text changes are not included.</p>
            </ActionForm>
            {value.versions.length > 0 && (
              <ActionForm
                label="Assign lesson"
                submit={async (data) => {
                  await api(`/lessons/${id}/assign`, 'POST', {
                    versionId: data.get('versionId'),
                    classroomId: data.get('classroomId'),
                    dueAt: data.get('dueAt')
                      ? new Date(String(data.get('dueAt'))).toISOString()
                      : null,
                  })
                  await cache.invalidateQueries({ queryKey: ['assignments'] })
                }}
              >
                <label>
                  Published version
                  <select name="versionId">
                    {value.versions.map((version) => (
                      <option key={version.id} value={version.id}>
                        Version {version.version}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Classroom
                  <select name="classroomId" required defaultValue="">
                    <option value="" disabled>
                      Select a classroom
                    </option>
                    {classrooms.data?.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Due date (optional)
                  <input type="datetime-local" name="dueAt" />
                </label>
              </ActionForm>
            )}
          </section>
        </div>
      )}
    </>
  )
}

export function AssignedLessons({
  classroomId,
  teacher = false,
}: {
  classroomId?: string
  teacher?: boolean
}) {
  const [page, setPage] = useState(1)
  const [subject, setSubject] = useState('')
  const [classFilter, setClassFilter] = useState('')
  const assignments = useQuery({
    queryKey: ['assignments', classroomId, page],
    refetchInterval: teacher ? false : 30000,
    queryFn: () =>
      api<Assignment[]>(
        `/assignments?page=${page}${classroomId ? `&classroomId=${classroomId}` : ''}`,
      ),
  })
  return (
    <section className="card assigned-lessons">
      <h2>{teacher ? 'Classroom lessons' : 'Your lessons'}</h2>
      {!classroomId &&
        new Set(assignments.data?.map((a) => a.classroomId)).size > 1 && (
          <label>
            Classroom
            <select
              value={classFilter}
              onChange={(event) => setClassFilter(event.target.value)}
            >
              <option value="">All classrooms</option>
              {[
                ...new Map(
                  assignments.data?.map((a) => [
                    a.classroomId,
                    a.classroom.name,
                  ]),
                ).entries(),
              ].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
      {!!assignments.data?.length && (
        <label>
          Subject
          <select
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          >
            <option value="">All subjects</option>
            {[
              ...new Set(
                assignments.data.map((a) => a.lessonVersion.subjectName),
              ),
            ].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      <ErrorMessage error={assignments.error} />
      {assignments.isError && (
        <button onClick={() => void assignments.refetch()}>
          Retry lessons
        </button>
      )}
      {assignments.isPending && <p role="status">Loading assigned lessons…</p>}
      {assignments.data?.length === 0 && (
        <p>
          {teacher
            ? 'No published lessons yet. Create a lesson for this classroom to get started.'
            : 'Your teacher has not shared a lesson yet. New lessons will appear here automatically.'}
        </p>
      )}
      <ul>
        {assignments.data
          ?.filter(
            (a) =>
              (!subject || a.lessonVersion.subjectName === subject) &&
              (!classFilter || a.classroomId === classFilter),
          )
          .map((a) => (
            <li key={a.id}>
              <Link
                to={
                  teacher
                    ? `/teacher/lessons/${a.lessonVersion.lessonId}/edit?step=publish`
                    : `/pupil/lessons/${a.id}`
                }
              >
                {a.lessonVersion.title}
              </Link>
              <p>
                {a.classroom.name} · {a.lessonVersion.subjectName}
              </p>
              {!teacher && a.classroom.teacher && (
                <p className="pupil-teacher">
                  <span className="teacher-avatar small" aria-hidden="true">
                    {a.classroom.teacher.displayName.slice(0, 1).toUpperCase()}
                  </span>{' '}
                  {a.classroom.teacher.displayName}
                </p>
              )}
              <p>
                {!teacher && a.learningState
                  ? {
                      NEW: 'New',
                      ONGOING: 'In progress',
                      LISTENED: 'Listening complete',
                    }[a.learningState]
                  : a.progress.length
                    ? `Continue listening · ${a.progress.filter((p) => p.completed).length} recording(s) listened to the end`
                    : 'Not started'}
              </p>
              {!teacher && a.resumeSessionId && (
                <Link
                  className="primary-link"
                  to={`/pupil/tutor/${a.resumeSessionId}`}
                >
                  Resume learning
                </Link>
              )}
              {a.dueAt && <p>Due {new Date(a.dueAt).toLocaleString()}</p>}
            </li>
          ))}
      </ul>
      <Pagination
        page={page}
        setPage={setPage}
        hasNext={assignments.data?.length === 50}
      />
    </section>
  )
}

export function PupilLesson() {
  const { id } = useParams()
  const lesson = useQuery({
    queryKey: ['assignment', id],
    queryFn: () => api<AssignedLesson>(`/assignments/${id}`),
    refetchOnWindowFocus: false,
  })
  const value = lesson.data
  return (
    <>
      <Link to="/pupil">Back to dashboard</Link>
      <ErrorMessage error={lesson.error} />
      {lesson.isError && (
        <button onClick={() => void lesson.refetch()}>Retry lesson</button>
      )}
      {lesson.isPending && <p role="status">Loading lesson…</p>}
      {value && (
        <>
          <h1>
            <mark>{value.lessonVersion.title}</mark>
          </h1>
          <p>
            {value.classroomName} · {value.lessonVersion.gradeBand}
          </p>
          {value.teacher && (
            <p className="pupil-teacher">
              <span className="teacher-avatar small" aria-hidden="true">
                {value.teacher.displayName.slice(0, 1).toUpperCase()}
              </span>
              {value.teacher.displayName}
            </p>
          )}
          <TutorLaunch assignmentId={id!} />
          <section className="card">
            <h2>About this lesson</h2>
            <p>{value.lessonVersion.description}</p>
            <ul>
              {value.lessonVersion.objectives.map((objective, index) => (
                <li key={index}>{objective}</li>
              ))}
            </ul>
          </section>
          <section className="card">
            <h2>Listen & learn</h2>
            <p>
              Your listening position is saved separately for each recording.
              Listening progress is not a measure of understanding.
            </p>
            {value.assets.filter((a) => a.kind === 'AUDIO').length === 0 && (
              <p>This is a text lesson. Read the materials below.</p>
            )}
            {value.assets
              .filter((a) => a.kind === 'AUDIO')
              .map((asset) => (
                <AudioPlayer
                  key={`${id}-${asset.id}`}
                  asset={asset}
                  assignmentId={id}
                  progress={value.progress.find((p) => p.assetId === asset.id)}
                />
              ))}
          </section>
          <section className="card">
            <h2>Lesson notes & materials</h2>
            <div className="lesson-text">
              {value.lessonVersion.notes || 'No additional written notes.'}
            </div>
            <ul>
              {value.assets
                .filter((a) => a.kind === 'MATERIAL')
                .map((asset) => (
                  <li key={asset.id}>
                    <Link to={`/materials/${asset.id}`}>
                      {fileTitle(asset.originalName)}
                    </Link>
                    {asset.extractedText && (
                      <p>Open this file to read the document.</p>
                    )}
                  </li>
                ))}
            </ul>
          </section>
          {value.lessonVersion.manualQuestions.length > 0 && (
            <section className="card">
              <h2>Think it through</h2>
              <p>
                Practice prompts for reflection. Responses are not graded or
                saved in this phase.
              </p>
              <ol>
                {value.lessonVersion.manualQuestions.map((q, index) => (
                  <li key={index}>{q.prompt}</li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}
    </>
  )
}
