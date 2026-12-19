import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../api'
import { ActionForm, ErrorMessage, Field } from '../ui'
import { ReviewedTextEditor } from '../ReviewedTextEditor'
import { reviewedSegments } from '../../source-review-text'
import type {
  Workspace,
  ReviewContent,
  ReviewQuestion,
  Source,
} from '../../intelligence-api'

const types = [
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_GAP',
  'SHORT_ANSWER',
  'EXTENDED',
  'REASONING',
  'ORAL',
] as const
const lines = (data: FormData, name: string) =>
  String(data.get(name) ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
const stamp = (ms: number) =>
  `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

export function ProcessingWorkspace({
  guided = false,
  lessonId,
}: { guided?: boolean; lessonId?: string } = {}) {
  const { id } = useParams()
  const activeId = lessonId ?? id
  const [tab, setTab] = useState(guided ? 'transcripts' : 'materials')
  const [versionId, setVersionId] = useState('')
  const [knowledgeId, setKnowledgeId] = useState('')
  const [audio, setAudio] = useState<{ id: string; startMs: number } | null>(
    null,
  )
  const player = useRef<HTMLAudioElement>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [submittingGeneration, setSubmittingGeneration] = useState(false)
  const workspace = useQuery({
    queryKey: ['processing', activeId],
    queryFn: () => api<Workspace>(`/lessons/${activeId}/processing`),
    refetchInterval: (query) =>
      query.state.data?.jobs.some((j) =>
        ['QUEUED', 'RUNNING'].includes(j.status),
      )
        ? 2000
        : false,
  })
  const value = workspace.data
  const selectedVersion =
    value?.versions.find((v) => v.id === versionId) ?? value?.versions[0]
  const records =
    value?.knowledge.filter((k) => k.lessonVersionId === selectedVersion?.id) ??
    []
  const knowledge = records.find((k) => k.id === knowledgeId) ?? records[0]
  const locked = !knowledge || knowledge.status !== 'DRAFT'
  const generationJob = value?.jobs.find(
    (job) =>
      job.kind === 'GENERATE' && job.lessonVersionId === selectedVersion?.id,
  )
  const generating =
    submittingGeneration ||
    (!!generationJob && ['QUEUED', 'RUNNING'].includes(generationJob.status))
  const pending =
    value?.jobs.some((j) => ['QUEUED', 'RUNNING'].includes(j.status)) ?? false
  async function action(path: string, body: object = {}, method = 'POST') {
    setError(null)
    setBusy(true)
    try {
      await api(path, method, body)
      await workspace.refetch()
    } catch (error) {
      setError(error)
    } finally {
      setBusy(false)
    }
  }
  async function saveContent(content: ReviewContent) {
    await api(`/knowledge/${knowledge!.id}/content`, 'PUT', {
      revision: knowledge!.revision,
      content,
    })
    await workspace.refetch()
  }
  const draftQuestions =
    knowledge?.content.questions.filter(
      (question) => question.status === 'DRAFT',
    ).length ?? 0
  const approveAll = () =>
    action(
      `/knowledge/${knowledge!.id}/content`,
      {
        revision: knowledge!.revision,
        content: {
          ...knowledge!.content,
          questions: knowledge!.content.questions.map((question) =>
            question.status === 'DRAFT'
              ? { ...question, status: 'APPROVED' }
              : question,
          ),
        },
      },
      'PUT',
    )
  function references(ids: string[]) {
    return (
      <div className="source-references">
        {ids.map((reference) => {
          const source = knowledge?.sources.find((s) =>
            s.segments.some((p) => p.id === reference),
          )
          const segment = source?.segments.find((s) => s.id === reference)
          if (!source || !segment)
            return <span key={reference}>Unavailable source</span>
          const label = `${source.name}${segment.page ? ` · page ${segment.page}` : ''}${segment.startMs !== null ? ` · ${stamp(segment.startMs)}–${stamp(segment.endMs!)}` : ''}`
          if (source.assetId && segment.startMs !== null)
            return (
              <button
                key={reference}
                onClick={() => {
                  setTab('transcripts')
                  setAudio({ id: source.assetId!, startMs: segment.startMs! })
                  if (player.current && audio?.id === source.assetId)
                    player.current.currentTime = segment.startMs! / 1000
                  setTimeout(
                    () =>
                      player.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'center',
                      }),
                    0,
                  )
                }}
              >
                {label}
              </button>
            )
          return source.assetId ? (
            <Link
              key={reference}
              to={`/materials/${source.assetId}${segment.page ? `?page=${segment.page}` : ''}`}
              target="_blank"
            >
              {label}
            </Link>
          ) : (
            <span key={reference}>{label}</span>
          )
        })}
      </div>
    )
  }
  return (
    <>
      {!guided && (
        <>
          <Link to={`/teacher/lessons/${id}/edit`}>Back to lesson editor</Link>
          <h1>
            <mark>Prepare your lesson</mark>
          </h1>
          <p>
            {value?.lesson.title} · Private teacher review. Nothing here is
            automatically approved or assigned to pupils.
          </p>
        </>
      )}
      <ErrorMessage error={error || workspace.error} />
      {workspace.isPending && (
        <p role="status">Loading processing workspace…</p>
      )}
      {workspace.isError && (
        <button onClick={() => void workspace.refetch()}>Try again</button>
      )}
      {value && (
        <div className="processing-workspace lesson-workbench">
          <div className="workbench-toolbar">
            <nav aria-label="Lesson workspace" className="workbench-tabs">
              {[
                ['materials', 'Materials'],
                ['transcripts', 'Transcripts'],
                ['generate', 'Generate'],
                ['summary', 'Summary'],
                ['questions', 'Questions & answers'],
                ['approve', 'Approve'],
              ]
                .filter(
                  ([key]) =>
                    !guided ||
                    !['materials', 'approve', 'generate'].includes(key),
                )
                .map(([key, label]) => (
                  <button
                    key={key}
                    aria-pressed={tab === key}
                    disabled={key !== 'materials' && !knowledge}
                    onClick={() => setTab(key)}
                  >
                    {label}
                  </button>
                ))}
            </nav>
            {guided && (
              <details className="workbench-generation-options">
                <summary>Advanced generation options</summary>
                <button
                  className="question-settings-link"
                  disabled={!knowledge || locked || pending}
                  onClick={() => setTab('generate')}
                >
                  Choose question settings
                </button>
              </details>
            )}
            {generating && (
              <p role="status" className="workbench-status">
                <span className="generation-spinner" aria-hidden="true" />{' '}
                Generating your review? You can keep reviewing your materials.
              </p>
            )}
          </div>
          {!guided && !value.configured && (
            <p className="notice">
              Live preparation is unavailable for this account or server. Your
              saved files and manual review remain available. Live AI requires
              an active account and an available allowance.
            </p>
          )}
          <section className="workbench-panel" hidden={tab !== 'materials'}>
            <h2>Prepare lesson materials</h2>
            {!selectedVersion ? (
              <p>
                Publish your lesson in the editor first, then return here to
                prepare its materials.
              </p>
            ) : (
              <>
                <label>
                  Lesson version
                  <select
                    value={selectedVersion.id}
                    onChange={(e) => {
                      setVersionId(e.target.value)
                      setKnowledgeId('')
                    }}
                  >
                    {value.versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        Version {v.version}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="compact-action"
                  disabled={busy || pending}
                  onClick={() =>
                    void action(`/lessons/${id}/processing`, {
                      versionId: selectedVersion.id,
                    })
                  }
                >
                  Extract
                </button>
              </>
            )}
            <p>
              Turn your recordings and uploaded materials into text you can
              review. Your original files stay unchanged. Lesson content may be
              sent to OpenAI for processing.
            </p>
            {value.jobs
              .filter(
                (job, index, jobs) =>
                  job.lessonVersionId === selectedVersion?.id &&
                  jobs.findIndex(
                    (candidate) =>
                      candidate.lessonVersionId === job.lessonVersionId &&
                      candidate.kind === job.kind,
                  ) === index,
              )
              .map((job) => (
                <div key={job.id} className="processing-job">
                  <strong>
                    {job.kind === 'PREPARE'
                      ? 'Lesson materials'
                      : 'Summary & questions'}
                    :{' '}
                    {{
                      QUEUED: 'Waiting to start',
                      RUNNING: 'Preparing?',
                      SUCCEEDED: 'Ready to review',
                      FAILED: 'Could not finish',
                    }[job.status] ?? 'Waiting'}
                  </strong>
                  <ErrorMessage error={job.error} />
                  {job.status === 'FAILED' && job.attempts < 3 && (
                    <button
                      disabled={busy || pending}
                      onClick={() => void action(`/jobs/${job.id}/retry`)}
                    >
                      Try again
                    </button>
                  )}
                </div>
              ))}
          </section>
          {knowledge && (
            <>
              {!guided && (
                <label className="workbench-version">
                  Review version
                  <select
                    value={knowledge.id}
                    onChange={(e) => setKnowledgeId(e.target.value)}
                  >
                    {records.map((k) => (
                      <option key={k.id} value={k.id}>
                        Version {k.sequence} ·{' '}
                        {k.status === 'APPROVED' ? 'Approved' : 'Draft'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!guided && locked && (
                <div className="actions workbench-revision-action">
                  <button
                    disabled={busy}
                    onClick={() =>
                      void action(`/knowledge/${knowledge.id}/revise`)
                    }
                  >
                    Create a new review revision
                  </button>
                </div>
              )}
              <section
                className="workbench-panel transcript-review-panel"
                hidden={tab !== 'transcripts'}
              >
                <h2>Review transcripts & materials</h2>
                <details className="review-instructions">
                  <summary>Review guidance</summary>
                  <p>
                    {guided
                      ? 'Read each source and save any corrections before generating your lesson review. You can confirm unchanged sources together above.'
                      : 'Save each source after checking it.'}{' '}
                    Corrected text is separate from the original machine
                    transcript. Changing sources clears derived content in this
                    draft.
                  </p>
                </details>
                {value.assets.some(
                  (asset) =>
                    asset.kind === 'AUDIO' &&
                    selectedVersion?.assetIds.includes(asset.id),
                ) && (
                  <label>
                    Original recording
                    <select
                      value={audio?.id ?? ''}
                      onChange={(e) =>
                        setAudio(
                          e.target.value
                            ? { id: e.target.value, startMs: 0 }
                            : null,
                        )
                      }
                    >
                      <option value="">Choose a recording</option>
                      {value.assets
                        .filter(
                          (a) =>
                            a.kind === 'AUDIO' &&
                            selectedVersion?.assetIds.includes(a.id),
                        )
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.originalName}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {audio && (
                  <audio
                    key={audio.id}
                    ref={player}
                    controls
                    preload="metadata"
                    src={`/api/assets/${audio.id}/content`}
                    aria-label="Original source recording"
                    onLoadedMetadata={() => {
                      if (player.current)
                        player.current.currentTime = audio.startMs / 1000
                    }}
                  />
                )}
                {knowledge.sources.map((source, sourceIndex) => (
                  <SourceReview
                    key={`${knowledge.id}-${knowledge.revision}-${sourceIndex}`}
                    source={source}
                    disabled={locked || pending}
                    references={references}
                    save={async (data) => {
                      await api(`/knowledge/${knowledge.id}/sources`, 'PUT', {
                        revision: knowledge.revision,
                        sourceIndex,
                        segments: source.segments.map((s) => ({
                          id: s.id,
                          text: String(data.get(s.id) ?? ''),
                        })),
                      })
                      await workspace.refetch()
                    }}
                  />
                ))}
              </section>
              <section
                className="workbench-panel"
                hidden={tab !== 'generate'}
                aria-busy={generating}
              >
                <h2>Generate lesson content</h2>
                <p>
                  Review your sources, then choose the questions you want. You
                  can discard generated content and start again without
                  approving it.
                </p>
                {!value.configured && (
                  <p>
                    Question generation is unavailable right now. You can still
                    choose settings and publish your written lesson.
                  </p>
                )}
                <fieldset disabled={locked || pending}>
                  <ActionForm
                    submitDisabled={!value.configured}
                    label={
                      generating
                        ? 'Generating…'
                        : 'Generate summary & questions'
                    }
                    busyLabel="Starting…"
                    successMessage=""
                    submit={async (data) => {
                      setSubmittingGeneration(true)
                      try {
                        await api(
                          `/knowledge/${knowledge.id}/generate`,
                          'POST',
                          {
                            revision: knowledge.revision,
                            settings: {
                              quantity: Number(data.get('quantity')),
                              difficulty: data.get('difficulty'),
                              types: data.getAll('types'),
                              objectives: lines(data, 'objectives'),
                            },
                          },
                        )
                        await workspace.refetch()
                      } finally {
                        setSubmittingGeneration(false)
                      }
                    }}
                  >
                    <Field
                      name="quantity"
                      label="Number of questions (1–20)"
                      type="number"
                      defaultValue="5"
                    />
                    <label>
                      Difficulty
                      <select name="difficulty" defaultValue="MEDIUM">
                        <option value="EASY">Easy</option>
                        <option value="MEDIUM">Medium</option>
                        <option value="HARD">Hard</option>
                      </select>
                    </label>
                    <div className="question-types">
                      {types.map((type) => (
                        <label key={type}>
                          <input
                            type="checkbox"
                            name="types"
                            value={type}
                            defaultChecked={type === 'SHORT_ANSWER'}
                          />
                          {type.toLowerCase().replaceAll('_', ' ')}
                        </label>
                      ))}
                    </div>
                    <p>
                      Each checked type will be included. Choose at least one
                      question per selected type.
                    </p>
                    <label>
                      Question learning objectives (optional)
                      <textarea
                        name="objectives"
                        maxLength={10000}
                        placeholder="One objective per line"
                      />
                    </label>
                  </ActionForm>
                </fieldset>
                {generating && (
                  <div
                    className="generation-progress"
                    role="status"
                    aria-live="polite"
                  >
                    <span className="generation-spinner" aria-hidden="true" />
                    <div>
                      <strong>
                        {submittingGeneration
                          ? 'Starting your review…'
                          : generationJob?.status === 'QUEUED'
                            ? 'Your review is next…'
                            : 'Generating your summary and questions…'}
                      </strong>
                      <p>
                        This may take a minute. Your review will appear below
                        when it’s ready.
                      </p>
                    </div>
                  </div>
                )}
                {!generating && generationJob?.status === 'SUCCEEDED' && (
                  <p role="status">
                    Your review is ready. Open Summary or Questions & answers.
                  </p>
                )}
                {!generating && generationJob?.status === 'FAILED' && (
                  <ErrorMessage
                    error={
                      generationJob.error ||
                      'Your review could not be generated. Please try again.'
                    }
                  />
                )}
                {!locked &&
                  Object.values(knowledge.content).some(
                    (items) => items.length > 0,
                  ) && (
                    <div className="actions">
                      <button
                        disabled={busy || pending}
                        onClick={async () => {
                          setBusy(true)
                          setError(null)
                          try {
                            await saveContent({
                              summary: [],
                              concepts: [],
                              terminology: [],
                              objectives: [],
                              warnings: [],
                              questions: [],
                            })
                          } catch (error) {
                            setError(error)
                          } finally {
                            setBusy(false)
                          }
                        }}
                      >
                        Discard generated content
                      </button>
                    </div>
                  )}
              </section>
              <section className="workbench-panel" hidden={tab !== 'summary'}>
                <h2>{guided ? 'Lesson content' : 'Review lesson knowledge'}</h2>
                {!!knowledge.content.warnings.length && (
                  <ErrorMessage
                    error={`Uncertainty & missing evidence: ${knowledge.content.warnings.join(' ')}`}
                  />
                )}
                {(['summary', 'concepts', 'objectives'] as const).map(
                  (category) => (
                    <div key={category}>
                      <h3>
                        {category === 'summary'
                          ? 'Summary'
                          : category === 'concepts'
                            ? 'Key concepts'
                            : 'Suggested learning objectives'}
                      </h3>
                      {knowledge.content[category].map((statement, index) => (
                        <div key={index}>
                          {locked ? (
                            <p>{statement.text}</p>
                          ) : (
                            <ActionForm
                              key={`${knowledge.revision}-${category}-${index}`}
                              label="Save"
                              submit={async (data) => {
                                const content = structuredClone(
                                  knowledge.content,
                                )
                                content[category][index].text = String(
                                  data.get('text'),
                                )
                                await saveContent(content)
                              }}
                            >
                              <label>
                                Statement
                                <textarea
                                  name="text"
                                  defaultValue={statement.text}
                                  maxLength={6000}
                                  required
                                />
                              </label>
                            </ActionForm>
                          )}
                          {references(statement.sourceIds)}
                        </div>
                      ))}
                    </div>
                  ),
                )}
                <h3>Terminology & definitions</h3>
                {knowledge.content.terminology.map((term, index) => (
                  <div key={index}>
                    {locked ? (
                      <p>
                        <strong>{term.term}:</strong> {term.definition}
                      </p>
                    ) : (
                      <ActionForm
                        key={`${knowledge.revision}-term-${index}`}
                        label="Save"
                        submit={async (data) => {
                          const content = structuredClone(knowledge.content)
                          content.terminology[index] = {
                            ...term,
                            term: String(data.get('term')),
                            definition: String(data.get('definition')),
                          }
                          await saveContent(content)
                        }}
                      >
                        <Field
                          name="term"
                          label="Term"
                          defaultValue={term.term}
                        />
                        <label>
                          Definition
                          <textarea
                            name="definition"
                            defaultValue={term.definition}
                            required
                            maxLength={6000}
                          />
                        </label>
                      </ActionForm>
                    )}
                    {references(term.sourceIds)}
                  </div>
                ))}
              </section>
              <section className="workbench-panel" hidden={tab !== 'questions'}>
                <h2>Review questions & answers</h2>
                {!locked && draftQuestions > 0 && (
                  <button
                    disabled={pending || busy}
                    onClick={() => void approveAll()}
                  >
                    Approve all
                  </button>
                )}
                {knowledge.content.questions.map((question) => (
                  <details key={`${knowledge.revision}-${question.id}`}>
                    <summary>
                      {question.question} · {question.status}
                    </summary>
                    <QuestionEditor
                      compact={guided}
                      question={question}
                      disabled={locked || pending}
                      save={async (q) =>
                        saveContent({
                          ...knowledge.content,
                          questions: knowledge.content.questions.map((old) =>
                            old.id === q.id ? q : old,
                          ),
                        })
                      }
                    />
                    {references(question.sourceIds)}
                    {!locked && (
                      <button
                        disabled={pending || busy || !value.configured}
                        onClick={() =>
                          void action(`/knowledge/${knowledge.id}/generate`, {
                            revision: knowledge.revision,
                            questionId: question.id,
                            settings: {
                              quantity: 1,
                              difficulty: question.difficulty,
                              types: [question.type],
                              objectives: [question.objective],
                            },
                          })
                        }
                      >
                        Regenerate
                      </button>
                    )}
                  </details>
                ))}
                {!locked && (
                  <details>
                    <summary>Add a question manually</summary>
                    <QuestionEditor
                      key={`new-${knowledge.revision}`}
                      disabled={pending}
                      question={{
                        id: crypto.randomUUID(),
                        type: 'SHORT_ANSWER',
                        difficulty: 'MEDIUM',
                        question: '',
                        options: [],
                        expectedAnswer: '',
                        alternatives: [],
                        explanation: '',
                        markingCriteria: [],
                        objective: '',
                        sourceIds: [],
                        status: 'DRAFT',
                      }}
                      save={async (question) =>
                        saveContent({
                          ...knowledge.content,
                          questions: [...knowledge.content.questions, question],
                        })
                      }
                    />
                  </details>
                )}
                <details>
                  <summary>Source segment IDs for manual questions</summary>
                  {knowledge.sources
                    .filter((s) => s.reviewed && !s.error)
                    .flatMap((s) =>
                      s.segments.map((segment) => (
                        <p key={segment.id}>
                          <code>{segment.id}</code> —{' '}
                          {(
                            segment.correctedText ?? segment.originalText
                          ).slice(0, 180)}
                        </p>
                      )),
                    )}
                </details>
              </section>
              {!locked && (
                <section
                  className="workbench-panel approval-panel"
                  hidden={tab !== 'approve'}
                >
                  <h2>Approve this supplementary revision</h2>
                  <p>
                    Approval freezes this knowledge revision. It does not modify
                    the published lesson or automatically expose answers to
                    pupils. Approve or reject every question first.
                  </p>
                  {draftQuestions > 0 && (
                    <>
                      <p>
                        {draftQuestions} questions and answers still need a
                        decision. Approve all remaining drafts together, or
                        review them individually.
                      </p>
                      <button
                        disabled={pending || busy}
                        onClick={() => void approveAll()}
                      >
                        Approve all
                      </button>
                    </>
                  )}
                  <fieldset disabled={pending}>
                    <ActionForm
                      label="Approve knowledge revision"
                      submit={async (data) => {
                        await api(
                          `/knowledge/${knowledge.id}/approve`,
                          'POST',
                          {
                            revision: knowledge.revision,
                            acknowledgeWarnings:
                              data.get('acknowledge') === 'on',
                          },
                        )
                        await workspace.refetch()
                      }}
                    >
                      <label className="checkbox-label">
                        <input type="checkbox" name="acknowledge" />I have
                        reviewed the sources, generated content and any
                        extraction errors or uncertainty.
                      </label>
                    </ActionForm>
                  </fieldset>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </>
  )
}

function SourceReview({
  source,
  disabled,
  references,
  save,
}: {
  source: Source
  disabled: boolean
  references: (ids: string[]) => React.ReactNode
  save: (data: FormData) => Promise<void>
}) {
  const editor = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState(false)
  return (
    <details className="source-review">
      <summary>
        {source.name} ·{' '}
        {source.error
          ? 'Failed'
          : source.reviewed
            ? 'Reviewed'
            : 'Needs review'}
      </summary>
      {source.error ? (
        <ErrorMessage error={source.error} />
      ) : (
        <fieldset disabled={disabled}>
          <ActionForm
            label="Save"
            submit={async (data) => {
              if (!editor.current) return
              setSaving(true)
              try {
                const segments = reviewedSegments(
                  editor.current,
                  source.segments.map((segment) => segment.id),
                )
                if (segments.some((segment) => segment.text.length > 20000))
                  throw new Error(
                    'This section is too long. Shorten the reviewed text before saving.',
                  )
                for (const segment of segments)
                  data.set(segment.id, segment.text)
                await save(data)
              } finally {
                setSaving(false)
              }
            }}
          >
            <ReviewedTextEditor
              source={source}
              disabled={disabled || saving}
              editorRef={editor}
            />
            <details>
              <summary>How this text was prepared</summary>
              <p>{source.method}</p>
            </details>
            <details>
              <summary>
                Original machine extraction and source references
              </summary>
              {source.segments.map((segment) => (
                <div key={segment.id}>
                  {references([segment.id])}
                  <p className="lesson-text">{segment.originalText}</p>
                </div>
              ))}
            </details>
          </ActionForm>
        </fieldset>
      )}
    </details>
  )
}

function QuestionEditor({
  question,
  disabled,
  save,
  compact = false,
}: {
  question: ReviewQuestion
  disabled: boolean
  save: (question: ReviewQuestion) => Promise<void>
  compact?: boolean
}) {
  return (
    <fieldset disabled={disabled}>
      <ActionForm
        label="Save"
        submit={async (data) =>
          save({
            id: question.id,
            type: data.get('type') as ReviewQuestion['type'],
            difficulty: data.get('difficulty') as ReviewQuestion['difficulty'],
            question: String(data.get('question')),
            options: lines(data, 'options'),
            expectedAnswer: String(data.get('answer')),
            alternatives: lines(data, 'alternatives'),
            explanation: String(data.get('explanation')),
            markingCriteria: lines(data, 'criteria'),
            objective: String(data.get('objective')),
            sourceIds: lines(data, 'sources'),
            status: data.get('status') as ReviewQuestion['status'],
          })
        }
      >
        <label>
          Question
          <textarea
            name="question"
            defaultValue={question.question}
            required
            maxLength={6000}
          />
        </label>
        <details open={!compact}>
          <summary>Question settings</summary>
          <label>
            Type
            <select name="type" defaultValue={question.type}>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Difficulty
            <select name="difficulty" defaultValue={question.difficulty}>
              {['EASY', 'MEDIUM', 'HARD'].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        </details>
        <label>
          Options (one per line; multiple choice only)
          <textarea name="options" defaultValue={question.options.join('\n')} />
        </label>
        <label>
          Expected answer
          <textarea
            name="answer"
            defaultValue={question.expectedAnswer}
            required
            maxLength={6000}
          />
        </label>
        <label>
          Acceptable alternatives (one per line)
          <textarea
            name="alternatives"
            defaultValue={question.alternatives.join('\n')}
          />
        </label>
        <label>
          Explanation
          <textarea
            name="explanation"
            defaultValue={question.explanation}
            required
            maxLength={6000}
          />
        </label>
        <details open={!compact}>
          <summary>Marking & source details</summary>
          <label>
            Marking criteria (one per line)
            <textarea
              name="criteria"
              defaultValue={question.markingCriteria.join('\n')}
              required
            />
          </label>
          <Field
            name="objective"
            label="Learning objective"
            defaultValue={question.objective}
            maxLength={6000}
          />
          <label>
            Source segment IDs (one per line)
            <textarea
              name="sources"
              defaultValue={question.sourceIds.join('\n')}
              required
            />
          </label>
        </details>
        <label>
          Review decision
          <select name="status" defaultValue={question.status}>
            <option value="DRAFT">Needs review</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </label>
      </ActionForm>
    </fieldset>
  )
}
