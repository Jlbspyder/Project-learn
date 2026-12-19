import { test, expect } from '@playwright/test'

test('opens a live AI guest workspace from the welcome page without signing in', async ({
  page,
}) => {
  await page.goto('/')
  await expect(
    page.getByRole('button', { name: 'Try live AI', exact: true }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Open a teacher workspace' }).click()
  await expect(page).toHaveURL(/\/teacher$/)
  const session = await (await page.request.get('/api/auth/me')).json()
  expect(session.user.isGuest).toBe(true)
  expect(session.user.role).toBe('TEACHER')
  const access = await page.request.get('/api/ai/access')
  expect(access.ok()).toBe(true)
  expect((await access.json()).allowed).toBe(true)
})
