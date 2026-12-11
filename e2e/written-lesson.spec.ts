import { test, expect } from '@playwright/test'

test('teacher reviews and publishes pasted text without audio, files or AI generation', async ({
  page,
}) => {
  await page.goto('/register')
  await page.getByLabel('Name', { exact: true }).fill('Written lesson teacher')
  await page
    .getByLabel('Email', { exact: true })
    .fill(`${crypto.randomUUID()}@written.test`)
  await page.getByLabel('Password').fill('Written-lesson-password!')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Edit', exact: true }),
  ).toBeVisible()
  const session = await (await page.request.get('/api/auth/me')).json()
  const classroom = await page.request.post('/api/classrooms', {
    headers: {
      'X-CSRF-Token': session.csrfToken,
      Origin: 'http://localhost:5174',
    },
    data: { name: 'Written class', gradeBand: 'Primary 2' },
  })
  expect(classroom.status()).toBe(201)
  await page
    .getByRole('link', { name: 'Create your first lesson', exact: true })
    .click()
  await page.getByLabel('Subject name', { exact: true }).fill('Science')
  await page.getByLabel('Lesson title').fill('Parts of a plant')
  await page
    .getByRole('combobox', { name: 'Class level', exact: true })
    .selectOption('Primary 2')
  const text =
    'Plants have roots, stems and leaves. Roots take in water from the soil.'
  await page.getByLabel('Teaching text').fill(text)
  await page.getByRole('button', { name: 'Save lesson', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Review your lesson', exact: true }),
  ).toBeVisible()
  await expect(page.locator('p').getByText(text, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '4. Publish', exact: true }).click()
  const review = page.getByRole('button', {
    name: 'Review lesson',
    exact: true,
  })
  await review.scrollIntoViewIfNeeded()
  const geometry = () =>
    review.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return {
        x: rect.x + scrollX,
        y: rect.y + scrollY,
        width: rect.width,
        height: rect.height,
      }
    })
  const before = await geometry()
  await review.hover()
  const after = await geometry()
  expect(after).toEqual(before)
  expect(
    await review.evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe('rgba(0, 0, 0, 0)')
  await review.click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Advanced generation options', { exact: true }).click()
  await page
    .getByRole('button', { name: 'Choose question settings', exact: true })
    .click()
  for (const type of [
    'multiple choice',
    'true false',
    'fill gap',
    'extended',
    'reasoning',
    'oral',
  ]) {
    const checkbox = page.getByRole('checkbox', { name: type, exact: true })
    await checkbox.check()
    await expect(checkbox).toBeChecked()
  }
  await page
    .getByRole('button', { name: 'Continue to publish', exact: true })
    .click()
  await page
    .getByRole('combobox', { name: 'Classroom', exact: true })
    .selectOption((await classroom.json()).id)
  await page
    .getByLabel(
      'I reviewed the transcript, lesson content, questions and answers.',
    )
    .check()
  await page
    .getByRole('button', { name: 'Publish to classroom', exact: true })
    .click()
  await expect(
    page.getByText('Your lesson is published.', { exact: true }),
  ).toBeVisible()
  const id = page.url().match(/lessons\/([a-f\d]{24})/)![1]
  const workspace = await (
    await page.request.get(`/api/lessons/${id}/processing`)
  ).json()
  expect(workspace.jobs).toHaveLength(0)
  expect(workspace.knowledge[0].content.questions).toHaveLength(0)
})
