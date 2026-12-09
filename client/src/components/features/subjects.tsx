import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Subject } from '../../api'
import { ActionForm, ErrorMessage, Field, Pagination } from '../ui'
export function Subjects({ createOnly = false }: { createOnly?: boolean }) {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const subjects = useQuery({
    enabled: !createOnly,
    queryKey: ['subjects', page],
    queryFn: () => api<Subject[]>(`/subjects?page=${page}`),
  })
  return (
    <>
      {createOnly && (
        <Link to="/teacher/subjects">Back to subject library</Link>
      )}
      <h1>
        {createOnly ? (
          <>
            Create a <mark>subject</mark>
          </>
        ) : (
          <>
            Your <mark>subjects</mark>
          </>
        )}
      </h1>
      <p>
        Organize the subjects you teach and reuse them across your lessons and
        classrooms.
      </p>
      <ErrorMessage error={subjects.error} />
      {subjects.isError && (
        <button onClick={() => void subjects.refetch()}>Retry</button>
      )}
      {!createOnly && (
        <div className="lesson-library-actions">
          <button onClick={() => navigate('/teacher/subjects/new')}>
            Create subject
          </button>
        </div>
      )}
      <div
        className={
          createOnly ? 'lesson-create-layout' : 'subject-library-layout'
        }
      >
        {!createOnly && (
          <section className="card subject-library">
            <h2>Subject library</h2>
            {subjects.isPending && <p role="status">Loading subjects…</p>}
            {subjects.data?.length === 0 && (
              <p>No subjects yet. Create your first subject.</p>
            )}
            {subjects.data?.map((s) => (
              <details key={`${s.id}-${s.name}-${s.description}`}>
                <summary>{s.name}</summary>
                <ActionForm
                  submit={async (data) => {
                    await api(`/subjects/${s.id}`, 'PATCH', {
                      name: data.get('name'),
                      description: data.get('description'),
                    })
                    await cache.invalidateQueries({ queryKey: ['subjects'] })
                  }}
                >
                  <Field
                    name="name"
                    label="Subject name"
                    defaultValue={s.name}
                  />
                  <Field
                    name="description"
                    label="Description"
                    required={false}
                    defaultValue={s.description}
                    maxLength={2000}
                  />
                </ActionForm>
              </details>
            ))}
            <Pagination
              page={page}
              setPage={setPage}
              hasNext={subjects.data?.length === 50}
            />
          </section>
        )}
        {createOnly && (
          <section className="card">
            <h2>Create subject</h2>
            <ActionForm
              label="Create subject"
              submit={async (data) => {
                await api('/subjects', 'POST', {
                  name: data.get('name'),
                  description: data.get('description'),
                })
                await cache.invalidateQueries()
                navigate('/teacher/subjects')
              }}
            >
              <Field name="name" label="Subject name" />
              <Field
                name="description"
                label="Description"
                required={false}
                maxLength={2000}
              />
            </ActionForm>
          </section>
        )}
      </div>
    </>
  )
}
