// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { ActionForm, ErrorMessage } from './ui'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('shows immediate generation feedback without claiming the queued review is saved', async () => {
  let finish!: () => void
  const request = new Promise<void>((resolve) => {
    finish = resolve
  })
  render(
    <ActionForm
      children={null}
      label="Generate summary & questions"
      busyLabel="Starting…"
      successMessage=""
      submit={() => request}
    />,
  )
  fireEvent.click(
    screen.getByRole('button', { name: 'Generate summary & questions' }),
  )
  expect(screen.getByRole('button', { name: 'Starting…' })).toBeDisabled()
  await act(async () => {
    finish()
    await request
  })
  expect(screen.queryByText('Saved successfully.')).not.toBeInTheDocument()
})

it('hides errors after five seconds without a dismiss button and resets for a new error', () => {
  vi.useFakeTimers()
  const { rerender } = render(<ErrorMessage error="First error" />)
  expect(
    screen.queryByRole('button', { name: 'Dismiss error' }),
  ).not.toBeInTheDocument()
  act(() => vi.advanceTimersByTime(4999))
  expect(screen.getByRole('alert')).toHaveTextContent('First error')
  rerender(<ErrorMessage error="Second error" />)
  act(() => vi.advanceTimersByTime(4999))
  expect(screen.getByRole('alert')).toHaveTextContent('Second error')
  act(() => vi.advanceTimersByTime(1))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  rerender(<ErrorMessage error={null} />)
  rerender(<ErrorMessage error="Second error" />)
  expect(screen.getByRole('alert')).toHaveTextContent('Second error')
})
