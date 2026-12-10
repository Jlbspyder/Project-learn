import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, allPages, type Subject } from '../../api'
import type { Lesson } from '../../lesson-api'
import { ActionForm, ErrorMessage } from '../ui'

type Topic = { id: string; title: string; lessonIds: string[] }
type Syllabus = {
  id: string
  subjectId: string
  gradeBand: string
  revision: number
  topics: Topic[]
}
const primaryGrade = (value: string) =>
  value.trim().replace(/^(?:primary\s*|p\s*)([1-6])$/i, 'Primary $1')

function Topics({ syllabus }: { syllabus: Syllabus }) {
  const cache = useQueryClient()
  const [topics, setTopics] = useState(syllabus.topics)
  const lessons = useQuery({
    queryKey: ['lessons', 'syllabus', syllabus.subjectId],
    queryFn: () => allPages<Lesson>(`/lessons?subjectId=${syllabus.subjectId}`),
  })
  const compatible =
    lessons.data?.filter(
      (l) => primaryGrade(l.gradeBand) === syllabus.gradeBand,
    ) ?? []
  function change(index: number, patch: Partial<Topic>) {
    setTopics((current) =>
      current.map((t, i) => (i === index ? { ...t, ...patch } : t)),
    )
  }
  return (
    <ActionForm
      label="Save topics"
      successMessage="Topics saved. Lessons stay private until you publish and assign them."
      submit={async () => {
        await api(`/syllabuses/${syllabus.id}`, 'PATCH', {
          revision: syllabus.revision,
          topics,
        })
        await cache.invalidateQueries({ queryKey: ['syllabuses'] })
      }}
    >
      <ErrorMessage error={lessons.error} />
      {lessons.isError && (
        <button type="button" onClick={() => void lessons.refetch()}>
          Retry lessons
        </button>
      )}
      {!topics.length && (
        <p>No topics yet. Plan a topic before creating its lesson.</p>
      )}
      <ol className="syllabus-topics">
        {topics.map((topic, index) => (
          <li key={topic.id}>
            <label>
              Topic {index + 1}
              <input
                required
                maxLength={120}
                value={topic.title}
                onChange={(e) => change(index, { title: e.target.value })}
              />
            </label>
            <div className="actions">
              <button
                type="button"
                aria-label={`Move ${topic.title || 'topic'} up`}
                disabled={index === 0}
                onClick={() =>
                  setTopics((current) => {
                    const next = [...current]
                    ;[next[index - 1], next[index]] = [
                      next[index],
                      next[index - 1],
                    ]
                    return next
                  })
                }
              >
                Move up
              </button>
              <button
                type="button"
                aria-label={`Move ${topic.title || 'topic'} down`}
                disabled={index === topics.length - 1}
                onClick={() =>
                  setTopics((current) => {
                    const next = [...current]
                    ;[next[index], next[index + 1]] = [
                      next[index + 1],
                      next[index],
                    ]
                    return next
                  })
                }
              >
                Move down
              </button>
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      'Remove this topic? Its lessons and classroom assignments will be kept. Save topics to confirm the change.',
                    )
                  )
                    setTopics((current) =>
                      current.filter((t) => t.id !== topic.id),
                    )
                }}
              >
                Remove topic
              </button>
            </div>
            <label>
              Attach existing lesson
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value)
                    change(index, {
                      lessonIds: [
                        ...new Set([...topic.lessonIds, e.target.value]),
                      ],
                    })
                }}
              >
                <option value="">Choose a lesson</option>
                {compatible
                  .filter((l) => !topic.lessonIds.includes(l.id))
                  .map((l) => (
                    <option value={l.id} key={l.id}>
                      {l.title}
                    </option>
                  ))}
              </select>
            </label>
            <ul>
              {topic.lessonIds.map((id) => (
                <li key={id}>
                  <Link to={`/teacher/lessons/${id}/edit`}>
                    {lessons.data?.find((l) => l.id === id)?.title ??
                      'Linked lesson'}
                  </Link>
                  <button
                    type="button"
                    onClick={() =>
                      change(index, {
                        lessonIds: topic.lessonIds.filter(
                          (value) => value !== id,
                        ),
                      })
                    }
                  >
                    Unlink lesson
                  </button>
                </li>
              ))}
            </ul>
            {syllabus.topics.some((t) => t.id === topic.id) ? (
              <Link
                to={`/teacher/lessons/new?${new URLSearchParams({ subject: syllabus.subjectId, grade: syllabus.gradeBand, title: topic.title, syllabus: syllabus.id, topic: topic.id })}`}
              >
                Create lesson from topic
              </Link>
            ) : (
              <p>Save topics before creating a lesson from this topic.</p>
            )}
          </li>
        ))}
      </ol>
      <button
        type="button"
        disabled={topics.length >= 100}
        onClick={() =>
          setTopics((current) => [
            ...current,
            { id: crypto.randomUUID(), title: '', lessonIds: [] },
          ])
        }
      >
        Add topic
      </button>
      <p className="muted">
        Save topic edits before opening a lesson. Removing or unlinking a topic
        keeps its lessons. Pupils see only lessons you publish and assign.
      </p>
    </ActionForm>
  )
}

export function SyllabusManager() {
  const cache = useQueryClient()
  const [selected, setSelected] = useState('')
  const syllabuses = useQuery({
    queryKey: ['syllabuses'],
    queryFn: () => api<Syllabus[]>('/syllabuses'),
    refetchOnWindowFocus: false,
  })
  const subjects = useQuery({
    queryKey: ['subjects', 'select'],
    queryFn: () => allPages<Subject>('/subjects'),
  })
  const value = syllabuses.data?.find((s) => s.id === selected)
  return (
    <section className="syllabus-manager">
      <h2>Plan your syllabus</h2>
      <p>
        Optional topic planning for your subject and class level. You can create
        lessons at any time.
      </p>
      <ErrorMessage error={syllabuses.error || subjects.error} />
      {(syllabuses.isError || subjects.isError) && (
        <button onClick={() => void cache.invalidateQueries()}>
          Retry syllabus
        </button>
      )}
      <details>
        <summary>Create syllabus</summary>
        <ActionForm
          label="Create syllabus"
          submit={async (data) => {
            const saved = await api<Syllabus>(
              '/syllabuses',
              'POST',
              Object.fromEntries(data),
            )
            await cache.invalidateQueries({ queryKey: ['syllabuses'] })
            setSelected(saved.id)
          }}
        >
          <label>
            Subject
            <select name="subjectId" required>
              <option value="">Choose a subject</option>
              {subjects.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Class level
            <select name="gradeBand" required>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>Primary {n}</option>
              ))}
            </select>
          </label>
          {subjects.data?.length === 0 && (
            <p>
              <Link to="/teacher/lessons?subjects=manage">
                Create a subject in Materials
              </Link>{' '}
              first.
            </p>
          )}
        </ActionForm>
      </details>
      {!syllabuses.data?.length && (
        <p>
          No syllabus yet. Use Create syllabus when you want to plan your
          topics.
        </p>
      )}
      <label>
        Your syllabuses
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Choose a syllabus</option>
          {syllabuses.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {subjects.data?.find((subject) => subject.id === s.subjectId)
                ?.name ?? 'Subject'}{' '}
              / {s.gradeBand}
            </option>
          ))}
        </select>
      </label>
      {value && (
        <>
          <h3>
            {subjects.data?.find((s) => s.id === value.subjectId)?.name} /{' '}
            {value.gradeBand}
          </h3>
          <Topics key={`${value.id}:${value.revision}`} syllabus={value} />
          <ActionForm
            label="Delete syllabus"
            successMessage="Syllabus removed. All lessons are kept."
            submit={async () => {
              if (
                !window.confirm(
                  'Delete this syllabus and its topic plan? All lessons, files and assignments will be kept.',
                )
              )
                return
              await api(`/syllabuses/${value.id}`, 'DELETE')
              setSelected('')
              await cache.invalidateQueries({ queryKey: ['syllabuses'] })
            }}
          >
            <p>Deleting a syllabus keeps your teaching materials.</p>
          </ActionForm>
        </>
      )}
    </section>
  )
}
