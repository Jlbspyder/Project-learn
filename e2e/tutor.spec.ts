import { test, expect } from '@playwright/test'

test('synthetic pupil learns with visuals, checks answers, retries, follows up and resumes', async ({
  browser,
}) => {
  test.setTimeout(90000)
  const teacher = await browser.newContext()
  const pupil = await browser.newContext()
  async function register(context: typeof teacher, role: string) {
    const response = await context.request.post('/api/auth/register', {
      headers: { Origin: 'http://localhost:5174' },
      data: {
        email: `${crypto.randomUUID()}@tutor-browser.test`,
        password: 'Tutor-browser-password!',
        displayName: 'Synthetic adult tester',
        role,
        demoAcknowledged: true,
      },
    })
    expect(response.status()).toBe(201)
    return (await response.json()).csrfToken as string
  }
  const csrf = await register(teacher, 'TEACHER')
  const pupilCsrf = await register(pupil, 'PUPIL')
  async function post(
    path: string,
    data: object,
    context = teacher,
    token = csrf,
  ) {
    const response = await context.request.post(`/api${path}`, {
      headers: { Origin: 'http://localhost:5174', 'X-CSRF-Token': token },
      data,
    })
    expect(response.ok(), await response.text()).toBe(true)
    return response.json()
  }
  const subject = await post('/subjects', { name: 'Mathematics' })
  const classroom = await post('/classrooms', {
    name: 'Synthetic Primary 2',
    gradeBand: 'Primary 2',
  })
  const invitation = await post(`/classrooms/${classroom.id}/invitations`, {
    expiresInHours: 24,
    usageLimit: 5,
  })
  await post('/enrollments', { code: invitation.code }, pupil, pupilCsrf)
  const lesson = await post('/lessons', {
    title: 'Sharing a pizza',
    subjectId: subject.id,
    gradeBand: 'Primary 2',
    notes: 'A quarter is one of four equal parts. Equal means the same size.',
  })
  const version = await post(`/lessons/${lesson.id}/publish`, {
    revision: lesson.revision,
  })
  const assignment = await post(`/lessons/${lesson.id}/assign`, {
    versionId: version.id,
    classroomId: classroom.id,
  })
  await post(`/lessons/${lesson.id}/processing`, { versionId: version.id })
  let workspace: {
    knowledge: {
      id: string
      revision: number
      sources: { segments: { id: string }[] }[]
    }[]
  }
  await expect
    .poll(async () => {
      workspace = await (
        await teacher.request.get(`/api/lessons/${lesson.id}/processing`)
      ).json()
      return workspace.knowledge.length
    })
    .toBe(1)
  const knowledge = workspace!.knowledge[0]
  const sourceId = knowledge.sources[0].segments[0].id
  const edited = await teacher.request.put(
    `/api/knowledge/${knowledge.id}/content`,
    {
      headers: { Origin: 'http://localhost:5174', 'X-CSRF-Token': csrf },
      data: {
        revision: knowledge.revision,
        content: {
          summary: [
            {
              text: 'A quarter is one of four equal parts.',
              sourceIds: [sourceId],
            },
          ],
          concepts: [],
          terminology: [],
          objectives: [],
          questions: [],
          warnings: [],
        },
      },
    },
  )
  expect(edited.ok()).toBe(true)
  const current = await edited.json()
  await post(`/knowledge/${knowledge.id}/approve`, {
    revision: current.revision,
    acknowledgeWarnings: true,
  })
  const page = await pupil.newPage()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/pupil/lessons/${assignment.id}`)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await page.getByRole('button', { name: 'Let’s practise' }).click()
  await page
    .getByRole('button', {
      name: 'Explain quarters',
      exact: true,
    })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Equal parts matter' }),
  ).toBeVisible()
  await expect(page.getByLabel('Ask a follow-up')).toBeHidden()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(
    page.getByRole('img', { name: '1 of 4 equal pizza slices highlighted' }),
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/tutor-explanation-390.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  const choice = (name: string) =>
    page
      .getByRole('button', { name: new RegExp(`${name}`) })
      .filter({ has: page.locator('svg') })
  await expect(
    page.getByRole('button', { name: 'Check', exact: true }),
  ).toBeDisabled()
  await choice('Picture A').click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Let’s work through it' }),
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/tutor-incorrect-390.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await page.getByRole('button', { name: 'Hint', exact: true }).click()
  await expect(
    page.getByText('Count the equal parts, then count the shaded parts.', {
      exact: true,
    }),
  ).toBeVisible()
  await choice('Picture B').click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Well done!' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Well done!' })).toBeVisible()
  for (const width of [390, 820, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    const back = page.getByRole('button', { name: 'Back', exact: true })
    expect(
      await back.evaluate((button) =>
        parseFloat(getComputedStyle(button).paddingLeft),
      ),
    ).toBeGreaterThan(0)
    if (width === 390) {
      const cards = await page.locator('.learning-choices').boundingBox()
      const actions = await page.locator('.learning-feedback').boundingBox()
      expect(actions!.y).toBeGreaterThanOrEqual(cards!.y + cards!.height)
    }
    await page.screenshot({
      path: `test-results/tutor-correct-${width}.png`,
      fullPage: true,
    })
  }
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  const monitor = await teacher.newPage()
  await monitor.goto(
    `/teacher/classrooms/${classroom.id}?lesson=${assignment.id}#progress`,
  )
  await expect(monitor.getByText('0/1 correct first try')).toBeVisible()
  await monitor
    .getByRole('button', { name: 'View details', exact: true })
    .click()
  await expect(
    monitor.getByText('Correct after a hint', { exact: true }),
  ).toBeVisible()
  await expect(
    monitor.locator('.performance-details').filter({
      has: monitor.getByText('Correct by the end', { exact: true }),
    }),
  ).toBeVisible()
  await monitor.reload()
  await expect(monitor.getByText('0/1 correct first try')).toBeVisible()
  await monitor.close()
  await expect(
    page.getByRole('heading', { name: 'Which picture shows one quarter?' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Well done!' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByLabel('Ask a follow-up').fill('Use a picture of an animal')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Which picture shows a dog?' }),
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/tutor-pictures-1280.png',
    fullPage: true,
  })
  await choice('Picture B').focus()
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Well done!' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByLabel('Ask a follow-up').fill('Give me a text choice')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Four', exact: true }).click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Well done!' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Keep learning', exact: true }),
  ).toBeVisible()
  const nextQuestion = page.waitForResponse(
    (response) =>
      response.url().endsWith('/ask') && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Keep learning', exact: true }).click()
  expect((await nextQuestion).ok()).toBe(true)
  await expect(
    page.getByRole('heading', { name: 'Equal parts matter' }),
  ).toBeVisible()
  await expect(page.locator('.learning-finished')).toHaveCount(0)
  await teacher.close()
  await pupil.close()
})
