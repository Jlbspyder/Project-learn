import { useEffect, useRef, useState } from 'react'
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
import { allPages } from '../../api'
import { displayErrorMessage } from '../../error-messages'

type PendingMaterial = { blob: Blob; name: string; durationMs?: number }
const primaryGrade = (value: string) =>
  value.trim().replace(/^(?:primary\s*|p\s*)([1-6])$/i, 'Primary $1')

function Details({
  lesson,
  classrooms,
  subjects,
  classroomId,
  initialSubjectId,
  initialGrade,
  initialTitle,
  save,
}: {
  lesson?: Lesson
  classrooms: Classroom[]
  subjects: Subject[]
  classroomId: string
  initialSubjectId: string
  initialGrade: string
  initialTitle: string
  save: (fields: DetailsFields, materials: PendingMaterial[]) => Promise<void>
}) {
  const [materials, setMaterials] = useState<PendingMaterial[]>([])
  const [mode, setMode] = useState('write')
  const [recordingPending, setRecordingPending] = useState(false)
  useEffect(() => {
    if (!materials.length) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [materials])
  const userId = useSession((state) => state.session?.user.id)
  const storageKey = `learn:unsaved:${userId}:${lesson?.id ?? `new:${classroomId}`}`
  const [fields, setFields] = useState<DetailsFields>(() => {
    const selected = lesson?.workflowClassroomId ?? classroomId
    const initial = {
      classroomId: selected,
      subjectId:
        lesson?.subjectId ?? (initialSubjectId || subjects[0]?.id || ''),
      newSubject: '',
      title: lesson?.title ?? initialTitle,
      gradeBand:
        lesson?.gradeBand ??
        (initialGrade ||
          primaryGrade(
            classrooms.find((c) => c.id === selected)?.gradeBand ?? '',
          )),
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
      label={lesson ? 'Save details' : 'Save lesson'}
      successMessage={lesson ? 'Draft saved.' : ''}
      submit={async () => {
        if (materials.length > 30)
          throw new Error(
            'Choose up to 30 files or recordings for one lesson. Remove extra materials, then save again.',
          )
        if (recordingPending)
          throw new Error(
            'Stop and save your recording, or discard it, before saving the lesson.',
          )
        const gradeBand =
          fields.gradeBand.trim() ||
          classrooms
            .find((c) => c.id === fields.classroomId)
            ?.gradeBand.trim() ||
          ''
        if (!gradeBand) {
          throw new Error(
            'Enter a class level, such as Primary 2, then try again.',
          )
        }
        await save({ ...fields, gradeBand }, materials)
        sessionStorage.removeItem(storageKey)
      }}
    >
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
        <select
          required
          value={fields.gradeBand}
          onChange={(e) => change({ gradeBand: e.target.value })}
        >
          <option value="">Choose a class level</option>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n}>Primary {n}</option>
          ))}
          {fields.gradeBand && !/^Primary [1-6]$/.test(fields.gradeBand) && (
            <option>{fields.gradeBand}</option>
          )}
        </select>
      </label>
      {!lesson && (
        <>
          <h3>Add material</h3>
          <div className="actions" aria-label="Material options">
            {['upload', 'write', 'record'].map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={mode === key}
                onClick={() => setMode(key)}
              >
                {key === 'upload'
                  ? 'Upload material'
                  : key === 'write'
                    ? 'Write lesson'
                    : 'Record audio'}
              </button>
            ))}
          </div>
          <div hidden={mode !== 'upload'}>
            <label>
              Upload material
              <input
                type="file"
                multiple
                accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.pdf,.doc,.docx,.png,.jpg,.jpeg,.txt"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  setMaterials((current) => [
                    ...current,
                    ...files.map((file) => ({
                      blob: file,
                      name: file.name,
                    })),
                  ])
                  e.target.value = ''
                }}
              />
            </label>
          </div>
          <div hidden={mode !== 'record'}>
            <Recorder
              busy={false}
              onPendingChange={setRecordingPending}
              upload={async (blob, name, durationMs) => {
                setMaterials((current) => [
                  ...current,
                  { blob, name, durationMs },
                ])
              }}
            />
          </div>
          <p className="muted">
            Combine written material, uploads and recordings. Selected files and
            recordings need Save lesson; they cannot survive a refresh.
          </p>
          <ul className="selected-materials">
            {materials.map((material, index) => (
              <li key={index}>
                {material.name}
                <button
                  className="remove-material"
                  aria-label={`Remove ${material.name}`}
                  title="Remove file"
                  type="button"
                  onClick={() =>
                    setMaterials((current) =>
                      current.filter((_, i) => i !== index),
                    )
                  }
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <label hidden={!lesson && mode !== 'write'}>
        Teaching text
        <textarea
          maxLength={50000}
          rows={6}
          value={fields.notes}
          onChange={(e) => change({ notes: e.target.value })}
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
  const draftId = useRef<string | null>(null)
  const uploaded = useRef(new Set<Blob>())
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const userId = useSession((state) => state.session?.user.id)
  const draftKey = `learn:unsaved:${userId}:new:${params.get('classroom') ?? ''}:saved-id`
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
    queryFn: () => allPages<Classroom>('/classrooms'),
  })
  const subjects = useQuery({
    queryKey: ['subjects', 'select'],
    queryFn: () => allPages<Subject>('/subjects'),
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
  const targetClassroom = shareClassroom || value?.workflowClassroomId || ''
  const published = useQuery({
    queryKey: ['assignments', 'workflow', targetClassroom],
    queryFn: () =>
      allPages<Assignment>(`/assignments?classroomId=${targetClassroom}`),
    enabled: !!targetClassroom,
  })
  const versionId = value?.preparedVersionId ?? work?.versions[0]?.id
  const knowledge = work?.knowledge.find((k) => k.lessonVersionId === versionId)
  const readableSources =
    knowledge?.sources.filter(
      (source) =>
        !source.error &&
        source.segments.some((segment) =>
          (segment.correctedText ?? segment.originalText).trim(),
        ),
    ) ?? []
  const readyToPublish =
    readableSources.length > 0 &&
    readableSources.every((source) => source.reviewed)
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
        Write, upload or record a lesson. Save it in your library, then prepare,
        review and share it when you are ready.
      </p>
      {id && (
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
      )}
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
      {(busy || percent !== null) && (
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
              initialGrade={params.get('grade') ?? ''}
              initialTitle={params.get('title') ?? ''}
              save={async (fields, materials) => {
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
                  workflowClassroomId: fields.classroomId || null,
                  description: fields.description,
                  notes: fields.notes,
                  objectives: value?.objectives ?? [],
                  tutoringInstructions: value?.tutoringInstructions ?? '',
                  manualQuestions: value?.manualQuestions ?? [],
                }
                const existingId =
                  id || draftId.current || sessionStorage.getItem(draftKey)
                const current = id
                  ? value
                  : existingId
                    ? await api<Lesson>(`/lessons/${existingId}`)
                    : null
                const saved = await api<Lesson>(
                  existingId ? `/lessons/${existingId}` : '/lessons',
                  existingId ? 'PATCH' : 'POST',
                  {
                    ...body,
                    ...(current ? { revision: current.revision } : {}),
                  },
                )
                draftId.current = saved.id
                sessionStorage.setItem(draftKey, saved.id)
                try {
                  for (const material of materials) {
                    if (uploaded.current.has(material.blob)) continue
                    setPercent(0)
                    try {
                      await uploadAsset(
                        saved.id,
                        material.blob,
                        material.name,
                        material.durationMs,
                        setPercent,
                      )
                      uploaded.current.add(material.blob)
                    } finally {
                      setPercent(null)
                    }
                  }
                } catch (cause) {
                  throw new Error(
                    'Some files could not be saved. Please try again.',
                    { cause },
                  )
                }
                if (params.get('syllabus') && params.get('topic')) {
                  const syllabuses = await api<
                    {
                      id: string
                      revision: number
                      topics: {
                        id: string
                        title: string
                        lessonIds: string[]
                      }[]
                    }[]
                  >('/syllabuses')
                  const syllabus = syllabuses.find(
                    (s) => s.id === params.get('syllabus'),
                  )
                  if (
                    !syllabus ||
                    !syllabus.topics.some(
                      (topic) => topic.id === params.get('topic'),
                    )
                  )
                    throw new Error(
                      'Your lesson was saved. The syllabus is unavailable; open Materials to attach it later.',
                    )
                  await api(`/syllabuses/${syllabus.id}`, 'PATCH', {
                    revision: syllabus.revision,
                    topics: syllabus.topics.map((t) =>
                      t.id === params.get('topic')
                        ? {
                            ...t,
                            lessonIds: [...new Set([...t.lessonIds, saved.id])],
                          }
                        : t,
                    ),
                  })
                }
                await cache.invalidateQueries({ queryKey: ['lessons'] })
                await cache.invalidateQueries({ queryKey: ['dashboard'] })
                await cache.invalidateQueries({ queryKey: ['syllabuses'] })
                sessionStorage.removeItem(draftKey)
                if (!id)
                  navigate(
                    `/teacher/lessons/${saved.id}/edit?step=${fields.notes.trim() && !materials.length && !saved.assets?.length ? 'review' : 'materials'}`,
                    {
                      replace: true,
                    },
                  )
                else {
                  await refresh()
                  go(
                    fields.notes.trim() &&
                      !materials.length &&
                      !saved.assets?.length
                      ? 'review'
                      : 'materials',
                  )
                }
              }}
            />
          </section>
          {value && (
            <>
              <section className="card" hidden={step !== 'materials'}>
                <h2>Record or upload</h2>
                <p>
                  Recordings and uploads are optional. You can review your saved
                  teaching text without adding either.
                </p>
                {!!value.notes.trim() && !value.assets.length && (
                  <button onClick={() => go('review')}>
                    Continue without recording
                  </button>
                )}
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
                        <p>{displayErrorMessage(job.error)}</p>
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
                {!knowledge &&
                  !pending &&
                  (value.notes.trim() && !value.assets.length ? (
                    <div className="card">
                      <h3>{value.title}</h3>
                      <p style={{ whiteSpace: 'pre-wrap' }}>{value.notes}</p>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void action(`/lessons/${id}/workflow/prepare`, {
                            revision: value.revision,
                            writtenOnly: true,
                          }).catch(() => {})
                        }
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <p>
                      Choose Prepare with AI in Materials to read your uploaded
                      files or recordings.
                    </p>
                  ))}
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
                          <p>
                            Optional: generate a summary and questions. You can
                            publish your saved, reviewed material without
                            generating these.
                          </p>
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
                    {readyToPublish && (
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
                {!readyToPublish && (
                  <p>
                    {knowledge
                      ? 'Review and save each readable source in Transcripts before publishing. Generating a summary and questions is optional.'
                      : 'Prepare your materials in Materials, then review and save the extracted text before publishing.'}{' '}
                    <button
                      className="text-action"
                      onClick={() => go('review')}
                    >
                      Review lesson
                    </button>
                  </p>
                )}
                {publishedHere && (
                  <>
                    <p className="success-notice" role="status">
                      Your lesson is published.
                    </p>
                    <Link to={`/teacher/classrooms/${targetClassroom}`}>
                      View classroom
                    </Link>
                  </>
                )}
                {!publishedHere && knowledge && readyToPublish && (
                  <ActionForm
                    label="Publish to classroom"
                    disabled={busy || pending}
                    successMessage="Your lesson is published."
                    submit={async (data) => {
                      await action(`/lessons/${id}/workflow/publish`, {
                        knowledgeId: knowledge.id,
                        revision: knowledge.revision,
                        classroomId: targetClassroom,
                        reviewed: true,
                        acknowledgeWarnings: data.get('reviewed') === 'on',
                      })
                    }}
                  >
                    <fieldset disabled={busy || pending}>
                      <label>
                        Classroom
                        <select
                          required
                          value={targetClassroom}
                          onChange={(e) => setShareClassroom(e.target.value)}
                        >
                          <option value="">Choose a classroom</option>
                          {classrooms.data.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} · {c.gradeBand}
                            </option>
                          ))}
                        </select>
                      </label>
                      {!classrooms.data.length && (
                        <p>
                          <Link to="/teacher?tab=classes">
                            Create a classroom
                          </Link>{' '}
                          when you are ready to share. Your lesson stays in your
                          library.
                        </p>
                      )}
                      <p>
                        Publishing approves your reviewed material, saved lesson
                        content and remaining draft questions and answers, keeps
                        rejected questions out, and makes this lesson available
                        to this classroom.
                      </p>
                      <label className="checkbox-label">
                        <input name="reviewed" type="checkbox" required />I
                        reviewed the material and any saved lesson content,
                        questions and answers, including any warnings shown
                        below. My saved changes are ready for pupils.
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
