import { test, expect } from '@playwright/test'

test('create lesson opens the form before file selection and uploads only after saving', async ({
  page,
}) => {
  await page.goto('/register')
  await page.getByLabel('Name', { exact: true }).fill('Upload teacher')
  await page.getByLabel('Account', { exact: true }).selectOption('TEACHER')
  await page
    .getByLabel('Email', { exact: true })
    .fill('upload-entry@demo.learn')
  await page.getByLabel('Password').fill('Upload-entry-password!')
  await page.getByLabel('I am an adult').check()
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Teaching dashboard' }),
  ).toBeVisible()
  const session = await (await page.request.get('/api/auth/me')).json()
  const headers = {
    Origin: 'http://localhost:5174',
    'X-CSRF-Token': session.csrfToken,
  }
  const classroom = await (
    await page.request.post('/api/classrooms', {
      headers,
      data: { name: 'Upload class', gradeBand: 'Primary 2' },
    })
  ).json()
  const subject = await page.request.post('/api/subjects', {
    headers: {
      Origin: 'http://localhost:5174',
      'X-CSRF-Token': session.csrfToken,
    },
    data: { name: 'English' },
  })
  expect(subject.status()).toBe(201)
  const creations: string[] = []
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/lessons'
    )
      creations.push(request.url())
  })
  await page
    .getByRole('button', {
      name: 'Create lesson',
      exact: true,
    })
    .click()
  await expect(page).toHaveURL(/\/teacher\/lessons\/new$/)
  expect(creations).toHaveLength(0)
  await expect(page.getByLabel('Upload a file', { exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Saved lessons', exact: true }),
  ).toHaveCount(0)
  expect(creations).toHaveLength(0)
  await page
    .getByRole('combobox', { name: 'Subject', exact: true })
    .selectOption({ label: 'English' })
  await page
    .getByRole('combobox', { name: 'Classroom', exact: true })
    .selectOption(classroom.id)
  await page.getByLabel('Lesson title').fill('English notes')
  await page
    .getByRole('button', {
      name: 'Continue',
      exact: true,
    })
    .click()
  await expect(page).toHaveURL(
    /\/teacher\/lessons\/[a-f\d]{24}\/edit\?step=materials$/,
  )
  await page.getByLabel('Upload a file', { exact: true }).setInputFiles({
    name: 'English notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Original educational notes'),
  })
  await page.getByRole('link', { name: 'English notes', exact: true }).click()
  await expect(page).toHaveURL(/\/materials\/[a-f\d]{24}$/)
  await expect(
    page.getByText('Original educational notes', { exact: true }),
  ).toBeVisible()
  expect(creations).toHaveLength(1)
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Dashboard' })
    .click()
  const materials = page.locator('.dashboard-lessons')
  await expect(materials.locator('li')).toHaveCount(1)
  await expect(
    materials.getByRole('link', { name: 'English notes', exact: true }),
  ).toHaveCSS('text-decoration-line', 'none')
  await expect(
    materials.getByRole('link', { name: 'Edit', exact: true }),
  ).toBeVisible()
  await expect(materials.locator('time')).not.toBeEmpty()
  page.once('dialog', (dialog) => dialog.dismiss())
  await materials
    .getByRole('button', { name: 'Delete English notes', exact: true })
    .click()
  await expect(materials.locator('li')).toHaveCount(1)
  page.once('dialog', (dialog) => dialog.accept())
  await materials
    .getByRole('button', { name: 'Delete English notes', exact: true })
    .click()
  await expect(materials).toHaveCount(0)
})
