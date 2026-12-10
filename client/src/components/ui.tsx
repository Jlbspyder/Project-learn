import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
const message = (error: unknown) => {
  if (error instanceof Error || typeof error === 'string') {
    const text = typeof error === 'string' ? error : error.message
    if (
      /failed to fetch|fetch failed|load failed|networkerror|network request failed/i.test(
        text,
      )
    )
      return "We couldn't connect to Learn. Please try again."
    return text
  }
  return 'Something went wrong. Please try again.'
}
export function ErrorMessage({ error }: { error: unknown }) {
  const [notice, setNotice] = useState({ error, visible: true })
  if (notice.error !== error) setNotice({ error, visible: true })
  useEffect(() => {
    if (!error) return
    const timer = window.setTimeout(
      () => setNotice({ error, visible: false }),
      5000,
    )
    return () => window.clearTimeout(timer)
  }, [error])
  return error && (notice.error !== error || notice.visible) ? (
    <p role="alert" className="error">
      {message(error)}
    </p>
  ) : null
}
export function Field({
  label,
  name,
  type = 'text',
  required = true,
  defaultValue = '',
  maxLength = 120,
}: {
  label: string
  name: string
  type?: string
  required?: boolean
  defaultValue?: string
  maxLength?: number
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        maxLength={maxLength}
        minLength={type === 'password' ? 8 : undefined}
        autoComplete={type === 'password' ? 'current-password' : undefined}
      />
    </label>
  )
}
export function ActionForm({
  children,
  submit,
  label = 'Save',
  busyLabel = 'Saving…',
  successMessage = 'Saved successfully.',
  disabled = false,
}: {
  children: ReactNode
  submit: (data: FormData) => Promise<void>
  label?: string
  busyLabel?: string
  successMessage?: string
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [success, setSuccess] = useState('')
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || disabled) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    setSuccess('')
    try {
      await submit(data)
      setSuccess(successMessage)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={handle}>
      <fieldset disabled={busy || disabled}>
        {children}
        <button type="submit">{busy ? busyLabel : label}</button>
      </fieldset>
      <ErrorMessage error={error} />
      <p role="status">{success}</p>
    </form>
  )
}
export function Pagination({
  page,
  setPage,
  hasNext,
}: {
  page: number
  setPage: (page: number) => void
  hasNext: boolean
}) {
  if (page === 1 && !hasNext) return null
  return (
    <nav aria-label="Pagination">
      <button disabled={page === 1} onClick={() => setPage(page - 1)}>
        Previous
      </button>
      <span>Page {page}</span>
      <button disabled={!hasNext} onClick={() => setPage(page + 1)}>
        Next
      </button>
    </nav>
  )
}
