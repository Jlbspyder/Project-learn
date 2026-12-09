import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, useSession, type Classroom, type Subject } from '../../api'
import { uploadAsset, type Lesson, type Assignment } from '../../lesson-api'
import type { Workspace } from '../../intelligence-api'
import { ActionForm, ErrorMessage } from '../ui'
import { Recorder } from '../Recorder'
import { AudioPlayer } from '../AudioPlayer'
import { ProcessingWorkspace } from './processing'
import { fileTitle } from '../../file-title'

function Details({
  lesson,
  classrooms,
  subjects,
  classroomId,
  initialSubjectId,
  save,
}: {
  lesson?: Lesson
  classrooms: Classroom[]
  subjects: Subject[]
  classroomId: string
  initialSubjectId: string
  save: (fields: DetailsFields) => Promise<void>
}) {
  const userId = useSession((state) => state.session?.user.id)
  const storageKey = `learn:unsaved:${userId}:${lesson?.id ?? `new:${classroomId}`}`
  const [fields, setFields] = useState<DetailsFields>(() => {
    const selected =
      lesson?.workflowClassroomId ??
      (classroomId || (classrooms.length === 1 ? classrooms[0].id : ''))
    const initial = {
      classroomId: selected,
      subjectId:
        lesson?.subjectId ?? (initialSubjectId || subjects[0]?.id || ''),
      newSubject: '',
      title: lesson?.title ?? '',
      gradeBand:
        lesson?.gradeBand ??
        classrooms.find((c) => c.id === selected)?.gradeBand ??
        '',
      description: lesson?.description ?? '',
      notes: lesson?.notes ?? '',
    }
    try {
      const restored = {
        ...initial,
        ...JSON.parse(sessionStorage.getItem(storageKey) ?? '{}'),
      }
      if (!restored.gradeBand?.trim()) {
        restored.gradeBand =
          classrooms.find((c) => c.id === restored.classroomId)?.gradeBand ?? ''
      }
      return restored
    } catch {
      return initial
    }
  })
  const change = (patch: Partial<DetailsFields>) => {
    const next = { ...fields, ...patch }
    setFields(next)
    sessionStorage.setItem(storageKey, JSON.stringify(next))
  }
  return (
    <ActionForm
      label={lesson ? 'Save details' : 'Continue'}
      successMessage={lesson ? 'Draft saved.' : ''}
      submit={async () => {
        const gradeBand =
          fields.gradeBand.trim() ||
          classrooms.find((c) => c.id === fields.classroomId)?.gradeBand.trim() ||
          ''
        if (!gradeBand) {
          throw new Error('Enter a class level, such as Primary 2, then try again.')
        }
        await save({ ...fields, gradeBand })
        sessionStorage.removeItem(storageKey)
      }}
    >
      <label>
        Classroom
        <select
          required
          value={fields.classroomId}
          onChange={(e) =>
            change({
              classroomId: e.target.value,
              gradeBand:
                classrooms.find((c) => c.id === e.target.value)?.gradeBand ??
                '',
            })
          }
        >
          <option value="">Choose a classroom</option>
          {classrooms.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {!classrooms.length && (
        <p>
          <Link to="/teacher">Create your first classroom</Link>. Your lesson
          details will be kept in this browser tab.
        </p>
      )}
      <label>
        Subject
        <select
          value={fields.subjectId}
          onChange={(e) => change({ subjectId: e.target.value })}
        >
          <option value="">New subject</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {!fields.subjectId && (
        <label>
          Subject name
          <input
            required
            maxLength={120}
            value={fields.newSubject}
            onChange={(e) => change({ newSubject: e.target.value })}
          />
        </label>
      )}
      <label>
        Lesson title
        <input
          required
          maxLength={120}
          value={fields.title}
          onChange={(e) => change({ title: e.target.value })}
        />
      </label>
      <label>
        Class level
        <input
          required
          maxLength={120}
          placeholder="For example, Primary 2"
          value={fields.gradeBand}
          onChange={(e) => change({ gradeBand: e.target.value })}
        />
      </label>
      <details>
        <summary>Optional lesson details</summary>
        <label>
          Description
          <textarea
            maxLength={4000}
            value={fields.description}
            onChange={(e) => change({ description: e.target.value })}
          />
        </label>
        <label>
          Teaching text
          <textarea
            maxLength={50000}
            value={fields.notes}
            onChange={(e) => change({ notes: e.target.value })}
          />
        </label>
      </details>
    </ActionForm>
  )
}
type DetailsFields = {
  classroomId: string
  subjectId: string
  newSubject: string
  title: string
  gradeBand: string
  description: string
  notes: string
}

export function LessonWorkflow() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate(),
    cache = useQueryClient()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [message, setMessage] = useState(''),
    [percent, setPercent] = useState<number | null>(null)
  const [shareClassroom, setShareClassroom] = useState('')
  const lesson = useQuery({
    queryKey: ['lesson', id],
    queryFn: () => api<Lesson>(`/lessons/${id}`),
    enabled: !!id,
  })
  const classrooms = useQuery({
    queryKey: ['classrooms', 'select'],
    queryFn: () => api<Classroom[]>('/classrooms'),
  })
  const subjects = useQuery({
    queryKey: ['subjects', 'select'],
    queryFn: () => api<Subject[]>('/subjects'),
  })
  const workspace = useQuery({
    queryKey: ['processing', id],
    queryFn: () => api<Workspace>(`/lessons/${id}/processing`),
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data?.jobs.some((j) =>
        ['QUEUED', 'RUNNING'].includes(j.status),
      )
        ? 2000
        : false,
  })
  const value = lesson.data,
    work = workspace.data
  const published = useQuery({
    queryKey: ['assignments', 'workflow', value?.workflowClassroomId],
    queryFn: () =>
      api<Assignment[]>(
        `/assignments?classroomId=${value!.workflowClassroomId}`,
      ),
    enabled: !!value?.workflowClassroomId,
  })
  const versionId = value?.preparedVersionId ?? work?.versions[0]?.id
  const knowledge = work?.knowledge.find((k) => k.lessonVersionId === versionId)
  const publishedHere =
    knowledge?.status === 'APPROVED' &&
    published.data?.some(
      (assignment) => assignment.lessonVersionId === versionId,
    )
  const pending = !!work?.jobs.some((j) =>
    ['QUEUED', 'RUNNING'].includes(j.status),
  )
  const step = id
    ? (params.get('step') ??
      (value?.preparedVersionId ? 'review' : 'materials'))
    : 'details'
  const go = (next: string) => setParams({ step: next })
  async function refresh() {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ['lesson', id] }),
      cache.invalidateQueries({ queryKey: ['processing', id] }),
      cache.invalidateQueries({ queryKey: ['lessons'] }),
      cache.invalidateQueries({ queryKey: ['assignments'] }),
    ])
  }
  async function action(path: string, body: object) {
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      await api(path, 'POST', body)
      await refresh()
    } catch (cause) {
      setError(cause)
      throw cause
    } finally {
      setBusy(false)
    }
  }
  async function upload(blob: Blob, name: string, durationMs?: number) {
    setBusy(true)
    setPercent(0)
    setError(null)
    try {
      await uploadAsset(id!, blob, name, durationMs, setPercent)
      await refresh()
      setMessage('File saved. Add another material or prepare your lesson.')
    } catch (cause) {
      setError(cause)
      throw cause
    } finally {
      setBusy(false)
      setPercent(null)
    }
  }
  return (
    <div className="guided-lesson">
      <Link
        to={
          value?.workflowClassroomId
            ? `/teacher/classrooms/${value.workflowClassroomId}`
            : '/teacher/lessons'
        }
      >
        Back to {value?.workflowClassroomId ? 'classroom' : 'lessons'}
      </Link>
      <h1>{value?.title ?? 'Create a lesson'}</h1>
      <p>
        Record or upload, review your lesson, then share it with your classroom.
      </p>
      <nav className="workflow-steps" aria-label="Lesson steps">
        {[
          ['details', '1. Lesson'],
          ['materials', '2. Materials'],
          ['review', '3. Review'],
          ['publish', '4. Publish'],
        ].map(([key, label]) => (
          <button
            key={key}
            disabled={!id || busy}
            aria-current={step === key ? 'step' : undefined}
            onClick={() => go(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      <ErrorMessage
        error={
          error ||
          lesson.error ||
          classrooms.error ||
          subjects.error ||
          workspace.error
        }
      />
      {(lesson.isError ||
        classrooms.isError ||
        subjects.isError ||
        workspace.isError) && (
        <button onClick={() => void cache.invalidateQueries()}>
          Try again
        </button>
      )}
      {busy && (
        <p role="status">
          {percent !== null ? `Saving file: ${percent}%` : 'Saving your work…'}
        </p>
      )}
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {(!id || value) && classrooms.data && subjects.data && (
        <>
          <section className="card" hidden={step !== 'details'}>
            <h2>Lesson details</h2>
            <Details
              key={id ?? 'new'}
              lesson={value}
              classrooms={classrooms.data}
              subjects={subjects.data}
              classroomId={params.get('classroom') ?? ''}
              initialSubjectId={params.get('subject') ?? ''}
              save={async (fields) => {
                let subjectId =
                  fields.subjectId ||
                  subjects.data?.find(
                    (subject) => subject.name === fields.newSubject.trim(),
                  )?.id
                if (!subjectId) {
                  subjectId = (
                    await api<Subject>('/subjects', 'POST', {
                      name: fields.newSubject,
                    })
                  ).id
                  await cache.invalidateQueries({ queryKey: ['subjects'] })
                }
                const body = {
                  subjectId,
                  title: fields.title,
                  gradeBand: fields.gradeBand,
                  workflowClassroomId: fields.classroomId,
                  description: fields.description,
                  notes: fields.notes,
                  objectives: value?.objectives ?? [],
                  tutoringInstructions: value?.tutoringInstructions ?? '',
                  manualQuestions: value?.manualQuestions ?? [],
                }
                const saved = await api<Lesson>(
                  id ? `/lessons/${id}` : '/lessons',
                  id ? 'PATCH' : 'POST',
                  { ...body, ...(value ? { revision: value.revision } : {}) },
                )
                if (!id)
                  navigate(`/teacher/lessons/${saved.id}/edit?step=materials`, {
                    replace: true,
                  })
                else {
                  await refresh()
                  go('materials')
                }
              }}
            />
          </section>
          {value && (
            <>
              <section className="card" hidden={step !== 'materials'}>
                <h2>Record or upload</h2>
                <p>
                  Record your teaching or choose audio, PDF, Word, images or
                  text. Saved files stay private until you publish.
                </p>
                <Recorder busy={busy || pending} upload={upload} />
                <label>
                  Upload a file
                  <input
                    type="file"
                    disabled={busy || pending}
                    accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.pdf,.doc,.docx,.png,.jpg,.jpeg,.txt"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      if (file) void upload(file, file.name).catch(() => {})
                      event.target.value = ''
                    }}
                  />
                </label>
                <p className="muted">
                  Save a recording before leaving this page. An unsaved
                  recording cannot survive a refresh.
                </p>
                {!value.assets.length && (
                  <p>
                    No files yet. Record above, upload a file or add teaching
                    text in Lesson details.
                  </p>
                )}
                {value.assets.map((asset) => (
                  <div className="asset" key={asset.id}>
                    {asset.kind === 'AUDIO' ? (
                      <AudioPlayer asset={asset} />
                    ) : (
                      <Link to={`/materials/${asset.id}`}>
                        {fileTitle(asset.originalName)}
                      </Link>
                    )}
                    <button
                      className="secondary-action"
                      disabled={busy || pending}
                      onClick={async () => {
                        setError(null)
                        try {
                          await api(
                            `/lessons/${id}/assets/${asset.id}`,
                            'DELETE',
                          )
                          await refresh()
                        } catch (cause) {
                          setError(cause)
                        }
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <p className="muted">
                  Preparing may send lesson content to OpenAI. Only use
                  synthetic or adult-provided teaching materials in this
                  preview.
                </p>
                <button
                  disabled={
                    busy ||
                    pending ||
                    (!value.assets.length && !value.notes.trim())
                  }
                  onClick={() =>
                    void action(`/lessons/${id}/workflow/prepare`, {
                      revision: value.revision,
                    })
                      .then(() => go('review'))
                      .catch(() => {})
                  }
                >
                  Prepare with AI
                </button>
              </section>
              <section hidden={step !== 'review'}>
                <h2>Review your lesson</h2>
                {pending && (
                  <div className="generation-progress" role="status">
                    <span className="generation-spinner" aria-hidden="true" />
                    Preparing your lesson. You can leave and return; completed
                    work is saved.
                  </div>
                )}
                {work?.jobs
                  .filter(
                    (job) =>
                      job.lessonVersionId === versionId &&
                      job.status === 'FAILED',
                  )
                  .map((job) => (
                    <div className="notice" key={job.id}>
                      <p>
                        Preparation stopped. Your saved materials and completed
                        work are safe.
                      </p>
                      <details>
                        <summary>What happened?</summary>
                        <p>{job.error}</p>
                      </details>
                      <button
                        disabled={busy || pending || job.attempts >= 3}
                        onClick={() =>
                          void action(`/jobs/${job.id}/retry`, {}).catch(
                            () => {},
                          )
                        }
                      >
                        Retry preparation
                      </button>
                    </div>
                  ))}
                {!knowledge && !pending && (
                  <p>Start with your materials, then choose Prepare with AI.</p>
                )}
                {knowledge && (
                  <>
                    {!knowledge.content.summary.length &&
                      knowledge.status === 'DRAFT' && (
                        <ActionForm
                          disabled={busy || pending}
                          label="Generate lesson review"
                          successMessage="Preparation started. Your summary and questions will appear here."
                          submit={async () =>
                            action(`/lessons/${id}/workflow/generate`, {
                              knowledgeId: knowledge.id,
                              revision: knowledge.revision,
                              reviewedSources: true,
                            })
                          }
                        >
                          <fieldset disabled={busy || pending}>
                            <label className="checkbox-label">
                              <input type="checkbox" required />I checked the
                              transcript and materials below. Use them to
                              prepare my summary and questions.
                            </label>
                          </fieldset>
                        </ActionForm>
                      )}
                    <ProcessingWorkspace guided lessonId={id} />
                    {!!knowledge.content.summary.length && (
                      <button
                        className="workflow-next"
                        disabled={busy || pending}
                        onClick={() => go('publish')}
                      >
                        Continue to publish
                      </button>
                    )}
                  </>
                )}
              </section>
              <section className="card" hidden={step !== 'publish'}>
                <h2>Publish to classroom</h2>
                {!knowledge?.content.summary.length && (
                  <p>
                    Prepare and review your lesson first.{' '}
                    <button onClick={() => go('review')}>Review lesson</button>
                  </p>
                )}
                {publishedHere && (
                  <div className="notice">
                    <p>
                      This lesson is published. Enrolled pupils can start
                      learning.
                    </p>
                    <Link
                      to={`/teacher/classrooms/${value.workflowClassroomId}`}
                    >
                      View classroom
                    </Link>
                    <p>
                      To change your recordings or materials, return to
                      Materials and prepare the saved lesson again.
                    </p>
                  </div>
                )}
                {!publishedHere &&
                  knowledge &&
                  !!knowledge.content.summary.length && (
                    <ActionForm
                      label="Publish to classroom"
                      disabled={busy || pending || !value.workflowClassroomId}
                      successMessage="Published! Enrolled pupils can find this lesson on their dashboard."
                      submit={async (data) => {
                        await action(`/lessons/${id}/workflow/publish`, {
                          knowledgeId: knowledge.id,
                          revision: knowledge.revision,
                          classroomId: value.workflowClassroomId,
                          reviewed: true,
                          acknowledgeWarnings: data.get('warnings') === 'on',
                        })
                      }}
                    >
                      <fieldset disabled={busy || pending}>
                        <p>
                          {classrooms.data.find(
                            (c) => c.id === value.workflowClassroomId,
                          )?.name ?? 'Choose a classroom in Lesson details'}
                        </p>
                        <p>
                          Publishing approves your saved lesson content and
                          remaining draft questions and answers, keeps rejected
                          questions out, and makes this lesson available to this
                          classroom.
                        </p>
                        <label className="checkbox-label">
                          <input type="checkbox" required />I reviewed the
                          transcript, lesson content, questions and answers. My
                          saved changes are ready for pupils.
                        </label>
                        {(knowledge.content.warnings.length > 0 ||
                          knowledge.sources.some((source) => source.error)) && (
                          <>
                            <ul>
                              {knowledge.content.warnings.map(
                                (warning, index) => (
                                  <li key={index}>{warning}</li>
                                ),
                              )}
                            </ul>
                            <label className="checkbox-label">
                              <input name="warnings" type="checkbox" required />
                              I reviewed the warnings and any materials that
                              could not be read.
                            </label>
                          </>
                        )}
                      </fieldset>
                    </ActionForm>
                  )}
                {work?.knowledge.some((k) => k.status === 'APPROVED') && (
                  <details className="workflow-reuse">
                    <summary>
                      Share an existing lesson with another classroom
                    </summary>
                    <label>
                      Classroom
                      <select
                        value={shareClassroom}
                        onChange={(e) => setShareClassroom(e.target.value)}
                      >
                        <option value="">Choose a classroom</option>
                        {classrooms.data.map((c) => (
                          <option value={c.id} key={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <ActionForm
                      label="Share lesson"
                      disabled={busy || pending || !shareClassroom}
                      successMessage="Lesson shared. No AI preparation was repeated."
                      submit={async () => {
                        const approved = work.knowledge.find(
                          (k) => k.status === 'APPROVED',
                        )!
                        await action(`/lessons/${id}/workflow/publish`, {
                          knowledgeId: approved.id,
                          revision: approved.revision,
                          classroomId: shareClassroom,
                          reviewed: true,
                          acknowledgeWarnings: true,
                          reuse: true,
                        })
                      }}
                    >
                      <p>
                        Share the most recently approved lesson. Its recordings
                        and reviewed content stay unchanged.
                      </p>
                    </ActionForm>
                  </details>
                )}
              </section>
              <details className="workflow-advanced">
                <summary>Advanced tools</summary>
                <Link to={`/teacher/lessons/${id}/advanced`}>
                  Original lesson editor
                </Link>{' '}
                ·{' '}
                <Link to={`/teacher/lessons/${id}/review`}>
                  Detailed review history
                </Link>
              </details>
            </>
          )}
        </>
      )}
    </div>
  )
}
