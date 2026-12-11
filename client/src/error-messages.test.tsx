// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { api, ApiError, useSession } from './api'
import {
  displayErrorMessage,
  generalErrorMessage,
  requestErrorMessage,
} from './error-messages'
import { uploadAsset } from './lesson-api'

afterEach(() => {
  vi.unstubAllGlobals()
  useSession.getState().setSession(null)
})

it.each([500, 502, 503, 504])(
  'keeps HTTP %i errors short, including non-JSON gateway responses',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('<html>Bad Gateway: private address</html>', { status }),
        ),
    )
    await expect(api('/auth/me')).rejects.toMatchObject({
      status,
      message: generalErrorMessage,
    })
    expect(
      requestErrorMessage(status, {
        error: {
          message:
            'Database unavailable. Check DATABASE_URL and npm.cmd run dev.',
        },
      }),
    ).toBe(generalErrorMessage)
  },
)

it.each([
  [401, /sign in again/],
  [403, /check your account/],
  [404, /choose another/],
  [409, /refresh and try again/],
  [413, /smaller one/],
  [415, /another file/],
  [429, /wait a moment/],
  [400, /required information/],
])('gives HTTP %i a brief plain-English message', (status, action) => {
  expect(requestErrorMessage(status, null)).toMatch(action)
})

it('uses form labels instead of raw validation details and preserves useful instructions', () => {
  const message = requestErrorMessage(400, {
    error: {
      details: [
        null,
        {
          field: 'gradeBand',
          message: 'Too small: expected string to have >=1 characters',
        },
        {
          field: 'title',
          message: 'Too small: expected string to have >=1 characters',
        },
      ],
    },
  })
  expect(message).toMatch(/class level.*Primary 2/)
  expect(message).toContain('lesson title')
  expect(message).not.toMatch(/gradeBand|Too small|>=/)
  const specific =
    'Your materials changed after preparation. Prepare the saved lesson again before publishing.'
  expect(requestErrorMessage(409, { error: { message: specific } })).toBe(
    specific,
  )
})

it('handles network, unreadable responses, security and microphone errors without developer instructions', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
  )
  await expect(api('/dashboard')).rejects.toMatchObject({
    status: 0,
    message: expect.stringMatching(/check your connection and try again/),
  })
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response('<html>unexpected page</html>', { status: 200 }),
      ),
  )
  await expect(api('/dashboard')).rejects.toBeInstanceOf(ApiError)
  expect(displayErrorMessage('Invalid CSRF token')).toBe(
    'Please refresh this page and try again.',
  )
  expect(
    displayErrorMessage(
      new DOMException('Permission denied', 'NotAllowedError'),
    ),
  ).toBe('Please allow microphone access and try recording again.')
  expect(displayErrorMessage(new Error('Invalid fraction'))).toBe(
    'The lesson could not be prepared. Please review your materials and try again.',
  )
  expect(displayErrorMessage(null)).toBe(generalErrorMessage)
  expect(
    displayErrorMessage(
      "Learn's local API server is not responding. Check the API terminal.",
    ),
  ).toBe(generalErrorMessage)
})

it('shows the same short error for a failed upload with a plain-text proxy response', async () => {
  class FakeXHR {
    status = 502
    responseText = 'Bad Gateway'
    upload = {}
    onload?: () => void
    open() {}
    setRequestHeader() {}
    send() {
      this.onload?.()
    }
  }
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
  await expect(
    uploadAsset(
      'lesson',
      new Blob(['source']),
      'notes.txt',
      undefined,
      () => {},
    ),
  ).rejects.toMatchObject({ status: 502, message: generalErrorMessage })
})
