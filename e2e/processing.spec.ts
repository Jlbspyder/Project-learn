import { test, expect } from '@playwright/test'

test('teacher prepares private sources, reviews a manual question and freezes a versioned knowledge revision without paid AI', async ({
  browser,
}) => {
  test.setTimeout(60000)
  const context = await browser.newContext()
  const page = await context.newPage()
  const registered = await context.request.post('/api/auth/register', {
    headers: { Origin: 'http://localhost:5174' },
    data: {
      email: `processing-browser-${crypto.randomUUID()}@demo.learn`,
      password: 'Processing-browser-password!',
      displayName: 'Synthetic review teacher',
      role: 'TEACHER',
      demoAcknowledged: true,
    },
  })
  expect(registered.status()).toBe(201)
  const { csrfToken } = await registered.json()
  const post = async (path: string, data: object) => {
    const response = await context.request.post(`/api${path}`, {
      headers: { Origin: 'http://localhost:5174', 'X-CSRF-Token': csrfToken },
      data,
    })
    expect(response.ok()).toBe(true)
    return response.json()
  }
  const subject = await post('/subjects', { name: 'Mathematics' })
  const lesson = await post('/lessons', {
    title: 'Adding counters',
    subjectId: subject.id,
    gradeBand: 'Ages 7–9',
    notes:
      'Two counters plus three counters equals five counters.' +
      '\nA counter is a small object used for counting.'.repeat(240),
  })
  await post(`/lessons/${lesson.id}/publish`, { revision: lesson.revision })
  await page.goto(`/teacher/lessons/${lesson.id}/review`)
  await page
    .getByRole('button', {
      name: 'Extract',
      exact: true,
    })
    .click()
  await expect(
    page.getByText('Lesson materials: Ready to review', { exact: true }),
  ).toBeVisible({ timeout: 15000 })
  await expect(page.getByText(/Live preparation is unavailable/)).toBeVisible()
  await page.getByRole('button', { name: 'Transcripts', exact: true }).click()
  const sourceReview = page
    .locator('details')
    .filter({
      has: page.locator('summary', { hasText: 'Written lesson notes' }),
    })
    .first()
  await sourceReview.locator('summary').first().click()
  await expect(
    page.getByRole('textbox', { name: 'Reviewed text', exact: true }),
  ).toHaveCount(1)
  await page
    .getByRole('textbox', { name: 'Reviewed text', exact: true })
    .fill(
      'Two counters plus three counters equals five counters. We can count all five together.',
    )
  const savedReview = page.waitForResponse(
    (response) =>
      response.url().endsWith('/sources') &&
      response.request().method() === 'PUT' &&
      response.ok(),
  )
  await sourceReview.getByRole('button', { name: 'Save', exact: true }).click()
  await savedReview
  const checked = await (
    await context.request.get(`/api/lessons/${lesson.id}/processing`)
  ).json()
  expect(checked.knowledge[0].sources[0].segments).toHaveLength(2)
  expect(checked.knowledge[0].sources[0].segments[0].correctedText).toContain(
    'count all five together',
  )
  await page.reload()
  await page
    .getByRole('button', { name: 'Questions & answers', exact: true })
    .click()
  await page.getByText('Add a question manually', { exact: true }).click()
  const form = page
    .locator('details')
    .filter({
      has: page.locator('summary', { hasText: 'Add a question manually' }),
    })
    .locator('form')
  await form
    .getByLabel('Question', { exact: true })
    .fill('How many counters are there altogether?')
  await form
    .getByLabel('Expected answer', { exact: true })
    .fill('Five counters')
  await form
    .getByLabel('Explanation', { exact: true })
    .fill('Two plus three equals five.')
  await form
    .getByLabel('Marking criteria', { exact: false })
    .fill('State five counters')
  await form
    .getByLabel('Learning objective', { exact: true })
    .fill('Add two small groups')
  const workspace = await (
    await context.request.get(`/api/lessons/${lesson.id}/processing`)
  ).json()
  const knowledge = workspace.knowledge[0]
  await form
    .getByLabel('Source segment IDs', { exact: false })
    .fill(knowledge.sources[0].segments[0].id)
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(
    page
      .locator('summary')
      .filter({ hasText: 'How many counters are there altogether?' }),
  ).toBeVisible()
  const saved = await (
    await context.request.get(`/api/lessons/${lesson.id}/processing`)
  ).json()
  const draft = saved.knowledge[0]
  const firstQuestion = draft.content.questions[0]
  const updated = await context.request.put(
    `/api/knowledge/${draft.id}/content`,
    {
      headers: { Origin: 'http://localhost:5174', 'X-CSRF-Token': csrfToken },
      data: {
        revision: draft.revision,
        content: {
          ...draft.content,
          questions: [
            firstQuestion,
            {
              ...firstQuestion,
              id: 'second-draft',
              question: 'What is two plus three?',
            },
            { ...firstQuestion, id: 'rejected-question', status: 'REJECTED' },
          ],
        },
      },
    },
  )
  expect(updated.ok()).toBe(true)
  await page.reload()
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('button', { name: 'Approve all', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Approve all', exact: true }),
  ).toHaveCount(0)
  const reviewed = await (
    await context.request.get(`/api/lessons/${lesson.id}/processing`)
  ).json()
  expect(reviewed.knowledge[0].content.questions[0].status).toBe('APPROVED')
  expect(reviewed.knowledge[0].content.questions[1].status).toBe('APPROVED')
  expect(reviewed.knowledge[0].content.questions[2].status).toBe('REJECTED')
  await page
    .getByRole('checkbox', { name: /I have reviewed the sources/ })
    .check()
  await page
    .getByRole('button', { name: 'Approve knowledge revision', exact: true })
    .click()
  await expect(
    page.getByRole('button', {
      name: 'Create a new review revision',
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    page.getByRole('combobox', { name: 'Review version' }),
  ).toContainText('Approved')
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await page.screenshot({
      path: `test-results/processing-${width}.png`,
      fullPage: true,
    })
  }
  await page
    .getByRole('button', { name: 'Create a new review revision', exact: true })
    .click()
  await expect(
    page.getByRole('combobox', { name: 'Review version' }),
  ).toContainText('Version 2 · Draft')
  const after = await (
    await context.request.get(`/api/lessons/${lesson.id}/processing`)
  ).json()
  expect(
    after.knowledge.find((k: { id: string }) => k.id === knowledge.id).status,
  ).toBe('APPROVED')
  await context.close()
})
