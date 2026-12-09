// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import App from './App'
import { useSession } from './api'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useSession.setState({ session: null })
})
describe('session recovery', () => {
  it('opens the product homepage and exposes account options only through the person icon', async () => {
    window.history.replaceState({}, '', '/')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Please sign in' } }),
      }),
    )
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '')
    }
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open')
    }
    render(<App />)
    expect(
      await screen.findByRole('heading', {
        name: /Make every lesson/,
      }),
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Try as a teacher' }),
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Try as a student' }),
    ).toBeVisible()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
    expect(
      screen.queryByText('Continue without an account'),
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open account menu' }))
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login',
    )
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }))
    expect(await screen.findByLabelText('Email')).toBeVisible()
    fireEvent.click(screen.getByRole('link', { name: 'Learn home' }))
    expect(
      await screen.findByRole('heading', {
        name: /Make every lesson/,
      }),
    ).toBeVisible()
  })
  it('offers retry on a failed session request and renders the accessible login form', async () => {
    window.history.replaceState({}, '', '/login')
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Please sign in' } }),
      })
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Network unavailable',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Retry connection' }))
    expect(
      await screen.findByRole('heading', { name: 'Welcome to Learn' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Email')).toBeRequired()
    expect(
      screen.getByLabelText('Password (at least 8 characters)'),
    ).toHaveAttribute('type', 'password')
    expect(
      screen.getByLabelText('Password (at least 8 characters)'),
    ).toHaveAttribute('minlength', '8')
  })
})
