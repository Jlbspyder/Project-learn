import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, type Subject } from '../api'
import { ActionForm, Field } from './ui'

export function SubjectTools({
  subjects,
  selectedId,
  select,
  open = false,
}: {
  subjects: Subject[]
  selectedId: string
  select: (id: string) => void
  open?: boolean
}) {
  const cache = useQueryClient()
  const [created, setCreated] = useState(0)
  const selected = subjects.find((subject) => subject.id === selectedId)
  return (
    <details className="subject-tools" open={open}>
      <summary>Manage subjects</summary>
      <p>
        Subjects organize the lessons shown above. Create one here or while
        setting up a lesson.
      </p>
      {selected ? (
        <ActionForm
          key={`${selected.id}-${selected.name}-${selected.description}`}
          label="Save subject"
          submit={async (data) => {
            await api(`/subjects/${selected.id}`, 'PATCH', {
              name: data.get('name'),
              description: data.get('description'),
            })
            await Promise.all([
              cache.invalidateQueries({ queryKey: ['subjects'] }),
              cache.invalidateQueries({ queryKey: ['lessons'] }),
            ])
          }}
        >
          <Field
            name="name"
            label="Subject name"
            defaultValue={selected.name}
          />
          <Field
            name="description"
            label="Subject description"
            required={false}
            defaultValue={selected.description}
            maxLength={2000}
          />
          <p>
            Changes apply to your drafts. Previously published lessons keep
            their original subject name.
          </p>
        </ActionForm>
      ) : (
        <p>
          Select a subject in the filter above to rename it or edit its
          description.
        </p>
      )}
      <details className="subject-create">
        <summary>New subject</summary>
        <ActionForm
          key={created}
          label="Create subject"
          submit={async (data) => {
            const subject = await api<Subject>('/subjects', 'POST', {
              name: data.get('name'),
              description: data.get('description'),
            })
            await cache.invalidateQueries({ queryKey: ['subjects'] })
            select(subject.id)
            setCreated((value) => value + 1)
          }}
        >
          <Field name="name" label="Subject name" />
          <Field
            name="description"
            label="Subject description"
            required={false}
            maxLength={2000}
          />
        </ActionForm>
      </details>
    </details>
  )
}
