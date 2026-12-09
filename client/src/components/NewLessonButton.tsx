import { useNavigate } from 'react-router-dom'

export function NewLessonButton({ subjectId = '' }: { subjectId?: string }) {
  const navigate = useNavigate()
  return (
    <button
      onClick={() =>
        navigate(
          `/teacher/lessons/new${subjectId ? `?subject=${subjectId}` : ''}`,
        )
      }
    >
      Create lesson
    </button>
  )
}
