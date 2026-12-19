import {
  useRef,
  useState,
  useEffect,
  useEffectEvent,
  type ReactNode,
} from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FaCheck, FaTimes, FaLightbulb, FaArrowRight } from 'react-icons/fa'
import { api } from '../../api'
import type { LearningSession } from '../../tutor-api'
import { LearningVisual } from '../LearningVisual'
import { ErrorMessage } from '../ui'
import { InteractiveActivity } from '../InteractiveActivity'
import { activityDefaults } from '../../activity-state'
import type { ActivityAnswer } from '../../../../server/intelligence/activity-grading'

export function TutorLaunch({
  assignmentId,
  children,
}: {
  assignmentId: string
  children?: ReactNode
}) {
  const navigate = useNavigate()
  const cache = useQueryClient()
  const open = useMutation({
    mutationFn: (mode: 'LEARN' | 'PRACTICE') =>
      api<LearningSession>(`/assignments/${assignmentId}/tutor`, 'POST', {
        mode,
      }),
    onSuccess: (session) => {
      cache.setQueryData(['tutor', session.id], session)
      navigate(`/pupil/tutor/${session.id}`)
    },
  })
  return (
    <section className="card tutor-launch">
      {children}
      <p className="eyebrow">A little help. A new way to learn.</p>
      <h2>Explore this lesson</h2>
      <p>
        See examples, try picture questions and build your understanding, one
        step at a time.
      </p>
      <div className="actions">
        <button
          className="progress-text-action"
          disabled={open.isPending}
          onClick={() => open.mutate('LEARN')}
        >
          Learn with me
        </button>
        <button
          className="progress-text-action"
          disabled={open.isPending}
          onClick={() => open.mutate('PRACTICE')}
        >
          Let’s practise
        </button>
      </div>
      {open.isPending && <p role="status">Opening your learning space…</p>}
      <ErrorMessage error={open.error} />
    </section>
  )
}

export function TutorWorkspace() {
  const { sessionId } = useParams()
  const cache = useQueryClient()
  const session = useQuery({
    queryKey: ['tutor', sessionId],
    queryFn: () => api<LearningSession>(`/tutor/${sessionId}`),
    refetchInterval: (q) => (q.state.data?.busy ? 2000 : false),
    retry: false,
  })
  const [question, setQuestion] = useState('')
  const [selected, setSelected] = useState('')
  const [answer, setAnswer] = useState<ActivityAnswer | null>(null)
  const [retrying, setRetrying] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const feedbackHeading = useRef<HTMLHeadingElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const [clip, setClip] = useState<LearningSession['evidence'][number] | null>(
    null,
  )
  const [audioError, setAudioError] = useState<unknown>(null)
  const value = session.data
  const mutate = useMutation({
    mutationFn: (body: {
      question?: string
      action?: string
      choiceId?: string
      answer?: ActivityAnswer
    }) =>
      api<LearningSession>(
        `/tutor/${sessionId}/${body.question ? 'ask' : 'interact'}`,
        'POST',
        { ...body, requestId: crypto.randomUUID(), revision: value!.revision },
      ),
    retry: false,
    onSuccess: (next, body) => {
      cache.setQueryData(['tutor', sessionId], next)
      if (body.question) {
        setQuestion('')
        setAnswer(null)
      }
      if (
        body.action !== 'CHECK' &&
        body.action !== 'BACK' &&
        body.action !== 'CONTINUE'
      ) {
        setSelected('')
        setRetrying(body.action === 'RETRY')
      } else setRetrying(false)
      setTimeout(() => {
        const target =
          body.action === 'CHECK' ? feedbackHeading.current : heading.current
        target?.focus()
      }, 0)
    },
    onError: () => {
      void session.refetch()
    },
  })
  const busy = mutate.isPending || !!value?.busy
  const turn = value?.current
  const block = turn?.reply.blocks[value?.step ?? 0]
  const activity =
    turn && value?.step === turn.reply.blocks.length
      ? turn.reply.activity
      : null
  const feedback = retrying || !activity ? null : turn?.feedback
  const choiceActivity = activity && 'choices' in activity ? activity : null
  const interactive = activity && !('choices' in activity) ? activity : null
  const activityAnswer = interactive
    ? activityDefaults(interactive, answer ?? turn?.activityState ?? {})
    : undefined
  const saveDraft = useEffectEvent(() => {
    if (answer && interactive && !busy && !feedback && !turn?.continued)
      mutate.mutate({ action: 'SAVE', answer })
  })
  useEffect(() => {
    if (!answer) return
    const timer = setTimeout(() => saveDraft(), 800)
    return () => clearTimeout(timer)
  }, [answer])
  const total = turn
    ? turn.reply.blocks.length + (turn.reply.activity ? 1 : 0)
    : 1
  const done = turn?.continued && (value?.step ?? 0) >= total
  const evidenceIds = block?.sourceIds ?? activity?.sourceIds ?? []
  const send = (text: string) => {
    setSelected('')
    setRetrying(false)
    mutate.mutate({ question: text })
  }
  return (
    <div className="learning-space">
      <div className="learning-top">
        <Link to="/pupil" aria-label="Leave learning space">
          <FaTimes aria-hidden="true" />
        </Link>
        <progress
          aria-label="Current learning activity progress"
          max={total}
          value={Math.min(value?.step ?? 0, total)}
        />
        <span>{value?.mode === 'PRACTICE' ? 'Practice' : 'Learn'}</span>
      </div>
      {session.isPending && <p role="status">Opening your lesson…</p>}
      <ErrorMessage error={session.error || mutate.error || audioError} />
      {session.isError && (
        <button onClick={() => void session.refetch()}>Try again</button>
      )}
      {value && (
        <>
          <p className="learning-subject">
            {value.lesson.subject} · {value.lesson.grade}
          </p>
          <h1 className="learning-title">{value.lesson.title}</h1>
          {busy && (
            <div className="generation-progress" role="status">
              <span className="generation-spinner" aria-hidden="true" />
              Thinking of a helpful way to explain…
            </div>
          )}
          {turn && !done && (
            <article className="learning-focus" aria-busy={busy}>
              {block && (
                <>
                  <span className="learning-tag">
                    {block.origin === 'LESSON'
                      ? 'From your lesson'
                      : 'An extra explanation'}
                  </span>
                  <h2 ref={heading} tabIndex={-1}>
                    {block.title}
                  </h2>
                  {block.type === 'worked' ? (
                    <ol className="worked-steps">
                      {block.steps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  ) : (
                    <p className="learning-copy">{block.text}</p>
                  )}
                  {block.type === 'visual' && (
                    <LearningVisual
                      visual={block.visual}
                      context={`${block.title} ${block.text}`}
                    />
                  )}
                </>
              )}
              {activity && (
                <>
                  <p className="learning-tag">Your turn</p>
                  <h2 ref={heading} tabIndex={-1}>
                    {activity.question}
                  </h2>
                  {interactive && (
                    <InteractiveActivity
                      key={`${value.turnCount}:${interactive.id}`}
                      activity={interactive}
                      value={activityAnswer!}
                      disabled={busy || !!feedback || turn.continued}
                      onChange={(next) => {
                        setAnswer(next)
                      }}
                    />
                  )}
                  {interactive && !feedback && !turn.continued && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        mutate.mutate({
                          action: 'SAVE',
                          answer: activityAnswer,
                        })
                      }
                    >
                      Save activity progress
                    </button>
                  )}
                  {choiceActivity && (
                    <div
                      className={`learning-choices ${activity.type === 'TEXT_SELECT' ? 'text-choices' : ''}`}
                      role="group"
                      aria-label="Answer choices"
                    >
                      {choiceActivity.choices.map((choice) => {
                        const checked =
                          selected === choice.id ||
                          (!!feedback && feedback.choiceId === choice.id)
                        return (
                          <button
                            key={choice.id}
                            className={`learning-choice ${checked ? 'is-selected' : ''} ${feedback?.choiceId === choice.id ? (feedback.correct ? 'is-correct' : 'is-incorrect') : ''}`}
                            aria-pressed={checked}
                            disabled={busy || !!feedback || turn.continued}
                            onClick={() => setSelected(choice.id)}
                          >
                            {choice.visual && (
                              <LearningVisual
                                visual={choice.visual}
                                context={activity.question}
                              />
                            )}
                            <span>{choice.label}</span>
                            {checked && (
                              <span className="choice-state">
                                {feedback ? (
                                  feedback.correct ? (
                                    <>
                                      <FaCheck /> Correct
                                    </>
                                  ) : (
                                    <>
                                      <FaTimes /> Try a different way
                                    </>
                                  )
                                ) : (
                                  <>
                                    <FaCheck /> Selected
                                  </>
                                )}
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {turn.hint && (
                    <p className="learning-hint">
                      <FaLightbulb aria-hidden="true" /> {turn.hint}
                    </p>
                  )}
                  {!feedback && !turn.continued && (
                    <button
                      className="hint-button"
                      disabled={busy}
                      onClick={() => mutate.mutate({ action: 'HINT' })}
                    >
                      Hint
                    </button>
                  )}
                </>
              )}
              {value.evidence
                .filter((e) => evidenceIds.includes(e.id) && e.assetId)
                .filter(
                  (e, index, evidence) =>
                    evidence.findIndex(
                      (other) =>
                        other.assetId === e.assetId &&
                        other.page === e.page &&
                        other.startMs === e.startMs &&
                        other.endMs === e.endMs,
                    ) === index,
                )
                .map((e) =>
                  e.startMs !== null ? (
                    <button
                      key={e.id}
                      className="evidence-link"
                      onClick={() => {
                        setClip(e)
                        setAudioError(null)
                      }}
                    >
                      Replay lesson
                    </button>
                  ) : (
                    <Link
                      className="evidence-link"
                      key={e.id}
                      to={`/materials/${e.assetId}${e.page ? `?page=${e.page}` : ''}`}
                    >
                      View material{e.page ? ` · page ${e.page}` : ''}
                    </Link>
                  ),
                )}
            </article>
          )}
          {clip && (
            <audio
              ref={audio}
              controls
              src={`/api/assets/${clip.assetId}/content`}
              aria-label="Teacher recording excerpt"
              onLoadedMetadata={() => {
                if (audio.current)
                  audio.current.currentTime = (clip.startMs ?? 0) / 1000
              }}
              onTimeUpdate={() => {
                if (
                  audio.current &&
                  clip.endMs &&
                  audio.current.currentTime >= clip.endMs / 1000
                )
                  audio.current.pause()
              }}
              onError={() =>
                setAudioError(
                  new Error(
                    'The lesson recording could not be opened. Please try again.',
                  ),
                )
              }
            />
          )}
          {done && (
            <div className="learning-finished">
              <FaCheck aria-hidden="true" />
              <h2 ref={heading} tabIndex={-1}>
                One step further!
              </h2>
              <p>
                You’ve explored this idea. Keep learning to explore another part
                of your lesson, or ask a follow-up below.
              </p>
              <button
                className="learning-continue"
                disabled={busy || value.turnCount >= 12}
                onClick={() =>
                  send(
                    'Continue teaching me the next idea from this lesson. Build on what we have covered, avoid repeating the same explanation, and give me a new example or activity.',
                  )
                }
              >
                Keep learning <FaArrowRight aria-hidden="true" />
              </button>
              {value.turnCount >= 12 && (
                <p>
                  This session has reached its question limit. Return to your
                  lesson to keep reading or try the other learning mode.
                </p>
              )}
            </div>
          )}
          <details
            className="learning-question"
            key={turn ? (done ? 'finished' : 'active') : 'start'}
            open={!turn || !!done}
          >
            <summary>{turn ? 'Ask your tutor' : 'Explore your lesson'}</summary>
            {!turn && (
              <>
                <h2>What would you like to explore?</h2>
                <p>
                  Ask about your lesson. We’ll use examples, pictures and small
                  practice steps.
                </p>
                <div className="question-suggestions">
                  {[
                    {
                      label: 'Show pictures',
                      prompt: 'Explain this lesson with a picture',
                    },
                    {
                      label: 'Practise',
                      prompt: 'Give me a practice question',
                    },
                    {
                      label: 'Explain quarters',
                      prompt: 'Help me understand one-quarter',
                    },
                  ].map(({ label, prompt }) => (
                    <button
                      key={label}
                      disabled={busy}
                      onClick={() => send(prompt)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (question.trim()) send(question.trim())
              }}
            >
              <label htmlFor="tutor-question">
                {turn ? 'Ask a follow-up' : 'Your question'}
              </label>
              <textarea
                id="tutor-question"
                maxLength={1000}
                rows={2}
                value={question}
                disabled={busy}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="What does this mean?"
              />
              <button
                disabled={busy || !question.trim() || value.turnCount >= 12}
              >
                Ask
              </button>
            </form>
            {turn && (
              <button
                disabled={busy || value.turnCount >= 12}
                className="hint-button"
                onClick={() =>
                  send(
                    'Please explain that differently with a simpler example and another visual question.',
                  )
                }
              >
                Explain again
              </button>
            )}
          </details>
          {done && turn && value.step > 0 && (
            <button
              className="hint-button learning-back"
              disabled={busy}
              onClick={() => mutate.mutate({ action: 'BACK' })}
            >
              Back
            </button>
          )}
          <p className="learning-footer">
            Practice helps you learn. It does not change school grades. AI can
            make mistakes—ask your teacher if something seems wrong.
          </p>
          {turn && !done && (
            <div
              className={`learning-feedback ${feedback ? (feedback.correct ? 'feedback-correct' : 'feedback-retry') : ''}`}
            >
              <div className="learning-feedback-copy">
                {feedback && (
                  <>
                    <h3 ref={feedbackHeading} tabIndex={-1}>
                      {feedback.correct === null
                        ? 'Exploration saved'
                        : feedback.correct
                          ? 'Well done!'
                          : 'Let’s work through it'}
                    </h3>
                    <p>{feedback.explanation}</p>
                    {feedback.correct === false &&
                      !turn.continued &&
                      turn.attempts < 5 && (
                        <button
                          disabled={busy}
                          onClick={() => mutate.mutate({ action: 'RETRY' })}
                        >
                          Try again
                        </button>
                      )}
                  </>
                )}
              </div>
              <div className="learning-navigation">
                {turn && value.step > 0 && (
                  <button
                    className="hint-button learning-back"
                    disabled={busy}
                    onClick={() => mutate.mutate({ action: 'BACK' })}
                  >
                    Back
                  </button>
                )}
                {activity && !feedback && !turn.continued ? (
                  <button
                    className="learning-primary"
                    disabled={(!interactive && !selected) || busy}
                    onClick={() =>
                      mutate.mutate({
                        action: 'CHECK',
                        choiceId: selected || undefined,
                        answer: activityAnswer,
                      })
                    }
                  >
                    Check
                  </button>
                ) : (
                  <button
                    className="learning-primary learning-next"
                    disabled={busy}
                    onClick={() => mutate.mutate({ action: 'CONTINUE' })}
                  >
                    Continue <FaArrowRight aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
