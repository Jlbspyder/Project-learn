import { test, expect } from '@playwright/test'

test('guided classroom → recording/upload → reviewed lesson → publication → pupil learning and classroom reuse', async ({
  browser,
}) => {
  test.setTimeout(120000)
  const teacher = await browser.newContext({ permissions: ['microphone'] }),
    pupil = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await teacher.newPage(),
    child = await pupil.newPage()
  const email = `${crypto.randomUUID()}@workflow.test`
  await pupil.request.post('/api/auth/register', {
    headers: { Origin: 'http://localhost:5174' },
    data: {
      email,
      role: 'PUPIL',
      displayName: 'Synthetic learner',
      password: 'Workflow-demo-password',
      demoAcknowledged: true,
    },
  })
  await page.goto('/register')
  await page.getByLabel('Name', { exact: true }).fill('Synthetic teacher')
  await page
    .getByLabel('Email', { exact: true })
    .fill(`${crypto.randomUUID()}@workflow.test`)
  await page.getByLabel('Password').fill('Workflow-demo-password')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await page
    .getByRole('navigation', { name: 'Teaching workspace' })
    .getByRole('link', { name: 'Classes', exact: true })
    .click()
  await page.getByLabel('Classroom name').fill('Primary 2 Blue')
  await page.getByLabel('Grade / age band').fill('Primary 2')
  await page
    .getByRole('button', { name: 'Create classroom', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Primary 2 Blue' }),
  ).toBeVisible()
  const classroomId = page.url().split('/').at(-1)!
  await page
    .getByRole('navigation', { name: 'Classroom sections' })
    .getByRole('link', { name: 'Pupils', exact: true })
    .click()
  await page.getByLabel('Existing pupil email').fill(email)
  await page.getByRole('button', { name: 'Add pupil', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Remove Synthetic learner', exact: true }),
  ).toBeVisible()
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.screenshot({
      path: `test-results/workflow-classroom-${width}.png`,
      fullPage: true,
    })
  }
  await page
    .getByRole('navigation', { name: 'Classroom sections' })
    .getByRole('link', { name: 'Lessons', exact: true })
    .click()
  await page.getByRole('link', { name: 'Create lesson', exact: true }).click()
  await expect(
    page.getByRole('combobox', { name: 'Class level', exact: true }),
  ).toHaveValue('Primary 2')
  await page.getByLabel('Subject name', { exact: true }).fill('Mathematics')
  await page.getByLabel('Lesson title').fill('Sharing quarters')
  // Unsaved form details survive a refresh in this authenticated browser tab.
  await page.reload()
  await expect(page.getByLabel('Lesson title')).toHaveValue('Sharing quarters')
  await page.getByRole('button', { name: 'Save lesson', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Record or upload' }),
  ).toBeVisible()
  const lessonId = page.url().match(/lessons\/([a-f\d]{24})/)![1]
  await page
    .getByRole('button', { name: 'Start recording', exact: true })
    .click()
  await expect(
    page.getByText('Recording in progress', { exact: true }),
  ).toBeVisible()
  await page.waitForTimeout(1200)
  await page
    .getByRole('button', { name: 'Stop recording', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Save recording', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Teacher-recording', exact: true }),
  ).toBeVisible()
  await page.getByLabel('Upload a file', { exact: true }).setInputFiles({
    name: 'Quarter notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('A quarter is one of four equal parts.'),
  })
  await expect(
    page.getByRole('link', { name: 'Quarter notes', exact: true }),
  ).toBeVisible()
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.screenshot({
      path: `test-results/workflow-materials-${width}.png`,
      fullPage: true,
    })
  }
  await page
    .getByRole('button', { name: 'Prepare with AI', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Generate lesson review', exact: true }),
  ).toBeVisible({ timeout: 20000 })
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Review your lesson', exact: true }),
  ).toBeVisible()
  await page
    .locator('summary')
    .filter({ hasText: 'teacher-recording.webm' })
    .first()
    .click()
  await expect(
    page.getByRole('textbox', { name: 'Reviewed text', exact: true }).first(),
  ).toHaveValue(/A quarter is one of four equal parts\./)
  await page.getByLabel('I checked the transcript and materials below.').check()
  await page
    .getByRole('button', { name: 'Generate lesson review', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Continue to publish', exact: true }),
  ).toBeVisible({ timeout: 20000 })
  await page
    .getByRole('button', { name: 'Questions & answers', exact: true })
    .click()
  await expect(
    page
      .locator('summary')
      .filter({ hasText: 'How many equal parts make quarters?' }),
  ).toHaveCount(3)
  await page.getByRole('button', { name: 'Summary', exact: true }).click()
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await page.screenshot({
      path: `test-results/workflow-review-${width}.png`,
      fullPage: true,
    })
  }
  await page
    .getByRole('button', { name: 'Continue to publish', exact: true })
    .click()
  await page
    .getByLabel(
      'I reviewed the transcript, lesson content, questions and answers.',
    )
    .check()
  // A recoverable network failure must leave the review and checkbox available.
  await page.route(
    '**/workflow/publish',
    (route) =>
      route.fulfill({
        status: 503,
        json: {
          error: { message: 'Temporary connection problem. Please try again.' },
        },
      }),
    { times: 1 },
  )
  await page
    .getByRole('button', { name: 'Publish to classroom', exact: true })
    .click()
  await expect(page.getByRole('alert').first()).toContainText(
    'An error occurred. Please try again.',
  )
  await page
    .getByRole('button', { name: 'Publish to classroom', exact: true })
    .click()
  await expect(
    page.getByText('Your lesson is published.', { exact: true }),
  ).toBeVisible()
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.screenshot({
      path: `test-results/workflow-publish-${width}.png`,
      fullPage: true,
    })
  }
  await child.goto('/pupil')
  await expect(
    child.getByRole('link', { name: 'Sharing quarters', exact: true }),
  ).toBeVisible()
  await expect(child.getByText('New', { exact: true })).toBeVisible()
  await expect(child.getByText(/Version \d/)).toHaveCount(0)
  for (const width of [390, 1280]) {
    await child.setViewportSize({ width, height: 900 })
    await child.screenshot({
      path: `test-results/workflow-pupil-${width}.png`,
      fullPage: true,
    })
  }
  await child
    .getByRole('link', { name: 'Sharing quarters', exact: true })
    .click()
  await expect(
    child.getByRole('region', { name: 'teacher-recording.webm', exact: true }),
  ).toBeVisible()
  await expect(
    child.getByRole('link', { name: 'Quarter notes', exact: true }),
  ).toBeVisible()
  await Promise.all([
    child.waitForResponse(
      (response) =>
        response.url().includes('/progress') &&
        response.request().method() === 'PUT' &&
        response.ok(),
    ),
    child.getByRole('button', { name: 'Play recording', exact: true }).click(),
  ])
  await child.getByLabel('I’m testing with synthetic lesson data.').check()
  await child
    .getByRole('button', { name: 'Learn with me', exact: true })
    .click()
  await child
    .getByRole('button', { name: 'Explain quarters', exact: true })
    .click()
  await expect(
    child.getByRole('heading', { name: 'Equal parts matter', exact: true }),
  ).toBeVisible()
  const tutorUrl = child.url()
  await child.goto('/pupil')
  await child
    .getByRole('link', { name: 'Resume learning', exact: true })
    .click()
  expect(child.url()).toBe(tutorUrl)
  await child.getByRole('button', { name: 'Continue', exact: true }).click()
  await child.getByRole('button', { name: 'Continue', exact: true }).click()
  await child.getByRole('button', { name: /Picture B/ }).click()
  await child.getByRole('button', { name: 'Check', exact: true }).click()
  await child.getByRole('button', { name: 'Continue', exact: true }).click()
  const pupilSession = await (await pupil.request.get('/api/auth/me')).json()
  const assignments = await (
    await pupil.request.get(`/api/assignments?classroomId=${classroomId}`)
  ).json()
  const pupilHeaders = {
    Origin: 'http://localhost:5174',
    'X-CSRF-Token': pupilSession.csrfToken,
  }
  let practice = await (
    await pupil.request.post(`/api/assignments/${assignments[0].id}/tutor`, {
      headers: pupilHeaders,
      data: { mode: 'PRACTICE', demoAcknowledged: true },
    })
  ).json()
  practice = await (
    await pupil.request.post(`/api/tutor/${practice.id}/ask`, {
      headers: pupilHeaders,
      data: {
        requestId: crypto.randomUUID(),
        revision: practice.revision,
        question: 'Explain quarters',
      },
    })
  ).json()
  for (const action of ['CONTINUE', 'CONTINUE', 'CHECK', 'CONTINUE']) {
    const response = await pupil.request.post(
      `/api/tutor/${practice.id}/interact`,
      {
        headers: pupilHeaders,
        data: {
          requestId: crypto.randomUUID(),
          revision: practice.revision,
          action,
          ...(action === 'CHECK' ? { choiceId: 'b' } : {}),
        },
      },
    )
    expect(response.ok()).toBe(true)
    practice = await response.json()
  }
  const monitoring = await teacher.newPage()
  await monitoring.goto(`/teacher/classrooms/${classroomId}`)
  const tabs = monitoring.getByRole('navigation', {
    name: 'Classroom sections',
  })
  await expect(
    tabs.getByRole('link', { name: 'Overview', exact: true }),
  ).toHaveAttribute('aria-current', 'page')
  await expect(monitoring.getByLabel('Existing pupil email')).toBeHidden()
  await expect(
    monitoring.getByText('Age band: Primary 2', { exact: true }),
  ).toBeVisible()
  await tabs.getByRole('link', { name: 'Lessons', exact: true }).click()
  await expect(
    monitoring.getByRole('heading', { name: 'Classroom lessons', exact: true }),
  ).toBeVisible()
  await tabs.getByRole('link', { name: 'Pupils', exact: true }).click()
  await expect(
    monitoring.getByRole('heading', { name: 'Enrolled pupils', exact: true }),
  ).toBeVisible()
  await tabs.getByRole('link', { name: 'Progress', exact: true }).click()
  await expect(
    monitoring.getByRole('heading', { name: 'Pupil progress' }),
  ).toBeVisible()
  const projection = await (
    await teacher.request.get(`/api/classrooms/${classroomId}/progress`)
  ).json()
  expect(projection.rows[0].learn.metrics.responses).toBe(1)
  expect(projection.rows[0].recordings[0].positionMs).not.toBeNull()
  for (const width of [390, 820, 1280]) {
    await monitoring.setViewportSize({ width, height: 900 })
    await monitoring.goto(`/teacher/classrooms/${classroomId}#progress`)
    await expect(
      monitoring
        .locator('.teacher-progress')
        .getByRole('heading', { name: 'Pupil progress', exact: true }),
    ).toBeVisible()
    await monitoring.locator('.teacher-progress').screenshot({
      path: `docs/screenshots/teacher-progress-ui/classroom-${width}.png`,
    })
    await expect(
      monitoring.locator('.classroom-tabs a[aria-current="page"]'),
    ).toHaveCSS('text-decoration-line', 'none')
    await monitoring.locator('.classroom-page').screenshot({
      path: `docs/screenshots/teacher-progress-ui/navigation-${width}.png`,
    })
    await monitoring
      .locator('.teacher-progress')
      .getByLabel('Lesson', { exact: true })
      .selectOption(projection.rows[0].assignmentId)
    await expect(monitoring.getByRole('table')).toBeVisible()
    await expect(monitoring.getByText('1/1 correct first try')).toHaveCount(2)
    expect(
      await monitoring.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await monitoring.locator('.teacher-progress').screenshot({
      path: `docs/screenshots/teacher-progress-ui/lesson-${width}.png`,
    })
    await monitoring
      .locator('.teacher-progress')
      .getByLabel('Lesson', { exact: true })
      .selectOption('')
    await monitoring
      .locator('.teacher-progress')
      .getByLabel('Pupil', { exact: true })
      .selectOption(projection.rows[0].pupilId)
    await expect(monitoring.getByRole('table')).toBeVisible()
    await monitoring.locator('.teacher-progress').screenshot({
      path: `docs/screenshots/teacher-progress-ui/pupil-${width}.png`,
    })
    await monitoring
      .getByRole('button', { name: 'View details', exact: true })
      .click()
    await expect(
      monitoring.getByText('Correct by the end', { exact: true }),
    ).toHaveCount(2)
    await monitoring.locator('.teacher-progress').screenshot({
      path: `docs/screenshots/teacher-progress-ui/details-${width}.png`,
    })
    await monitoring
      .getByRole('button', { name: 'Hide details', exact: true })
      .click()
    await monitoring
      .getByRole('button', { name: 'Reset filters', exact: true })
      .click()
    await expect(monitoring.getByLabel('Pupil', { exact: true })).toHaveValue(
      '',
    )
  }
  await monitoring.reload()
  await expect(monitoring.getByText('1/1 correct first try')).toHaveCount(2)
  await monitoring.close()
  const session = await (await teacher.request.get('/api/auth/me')).json()
  const second = await (
    await teacher.request.post('/api/classrooms', {
      headers: {
        Origin: 'http://localhost:5174',
        'X-CSRF-Token': session.csrfToken,
      },
      data: { name: 'Primary 2 Green', gradeBand: 'Primary 2' },
    })
  ).json()
  const before = await (
    await teacher.request.get(`/api/lessons/${lessonId}/processing`)
  ).json()
  await page.reload()
  await page
    .getByText('Share an existing lesson with another classroom', {
      exact: true,
    })
    .click()
  await page
    .locator('.workflow-reuse')
    .getByRole('combobox', { name: 'Classroom', exact: true })
    .selectOption(second.id)
  await page.getByRole('button', { name: 'Share lesson', exact: true }).click()
  await expect(
    page.getByText('Lesson shared. No AI preparation was repeated.', {
      exact: true,
    }),
  ).toBeVisible()
  const after = await (
    await teacher.request.get(`/api/lessons/${lessonId}/processing`)
  ).json()
  expect(after.jobs.length).toBe(before.jobs.length)
  await page.goto(`/teacher/classrooms/${second.id}`)
  await page
    .getByRole('navigation', { name: 'Classroom sections' })
    .getByRole('link', { name: 'Lessons', exact: true })
    .click()
  await expect(
    page.getByRole('link', { name: 'Sharing quarters', exact: true }).last(),
  ).toBeVisible()
  const outsider = await browser.newContext()
  await outsider.request.post('/api/auth/register', {
    headers: { Origin: 'http://localhost:5174' },
    data: {
      email: `${crypto.randomUUID()}@workflow.test`,
      role: 'PUPIL',
      displayName: 'Other synthetic learner',
      password: 'Workflow-demo-password',
      demoAcknowledged: true,
    },
  })
  expect(
    (
      await outsider.request.get(`/api/lessons/${lessonId}/processing`)
    ).status(),
  ).toBe(403)
  const assets = (
    await (await teacher.request.get(`/api/lessons/${lessonId}`)).json()
  ).assets
  expect(
    (
      await outsider.request.get(`/api/assets/${assets[0].id}/content`)
    ).status(),
  ).toBe(404)
  await outsider.close()
  // Returning teacher: the existing classroom, subject and enrollment are reused.
  await page.getByRole('link', { name: 'Create lesson', exact: true }).click()
  await expect(
    page.getByRole('combobox', { name: 'Class level', exact: true }),
  ).toHaveValue('Primary 2')
  await page.getByLabel('Lesson title').fill('Another quarters lesson')
  await page.getByRole('button', { name: 'Save lesson', exact: true }).click()
  await page.getByLabel('Upload a file', { exact: true }).setInputFiles({
    name: 'More notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('A quarter is one of four equal parts.'),
  })
  await expect(
    page.getByRole('link', { name: 'More notes', exact: true }),
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Prepare with AI', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Generate lesson review', exact: true }),
  ).toBeEnabled({ timeout: 20000 })
  await page.getByLabel('I checked the transcript and materials below.').check()
  await page
    .getByRole('button', { name: 'Generate lesson review', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Continue to publish', exact: true }),
  ).toBeVisible({ timeout: 20000 })
  await page
    .getByRole('button', { name: 'Continue to publish', exact: true })
    .click()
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
  await teacher.close()
  await pupil.close()
})

test('private invitation survives sign-in and joins once without classroom credentials', async ({
  browser,
}) => {
  const teacher = await browser.newContext(),
    pupil = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const response = await teacher.request.post('/api/auth/register', {
    headers: { Origin: 'http://localhost:5174' },
    data: {
      email: `${crypto.randomUUID()}@invite.test`,
      role: 'TEACHER',
      displayName: 'Synthetic teacher',
      password: 'Invitation-demo-password',
      demoAcknowledged: true,
    },
  })
  const session = await response.json()
  const headers = {
    Origin: 'http://localhost:5174',
    'X-CSRF-Token': session.csrfToken,
  }
  const classroom = await (
    await teacher.request.post('/api/classrooms', {
      headers,
      data: { name: 'Invitation classroom', gradeBand: 'Primary 2' },
    })
  ).json()
  const invitation = await (
    await teacher.request.post(`/api/classrooms/${classroom.id}/invitations`, {
      headers,
      data: { expiresInHours: 24, usageLimit: 1 },
    })
  ).json()
  const page = await pupil.newPage()
  await page.goto(`/join#code=${invitation.code}`)
  await page.getByRole('button', { name: 'Open account menu' }).click()
  await page.getByRole('link', { name: 'Sign in', exact: true }).click()
  await page
    .getByRole('link', { name: 'Create an account', exact: true })
    .click()
  await page
    .getByLabel('Name', { exact: true })
    .fill('Synthetic invited learner')
  await page.getByLabel('Account', { exact: true }).selectOption('PUPIL')
  await page
    .getByLabel('Email', { exact: true })
    .fill(`${crypto.randomUUID()}@invite.test`)
  await page.getByLabel('Password').fill('Invitation-demo-password')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(page).toHaveURL(/\/join$/)
  await expect(page.getByLabel('Invitation code', { exact: true })).toHaveValue(
    invitation.code,
  )
  await page
    .getByRole('button', { name: 'Join classroom', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Invitation classroom', exact: true }),
  ).toBeVisible()
  await page.reload()
  await expect(page.getByText('You are enrolled.')).toBeVisible()
  const enrollments = await (
    await teacher.request.get(`/api/classrooms/${classroom.id}/enrollments`)
  ).json()
  expect(enrollments).toHaveLength(1)
  const guestInvitation = await (
    await teacher.request.post(`/api/classrooms/${classroom.id}/invitations`, {
      headers,
      data: { expiresInHours: 24, usageLimit: 1 },
    })
  ).json()
  const guest = await browser.newContext()
  const guestPage = await guest.newPage()
  await guestPage.goto('/teacher')
  await expect(
    guestPage.getByRole('button', { name: 'Edit', exact: true }),
  ).toBeVisible()
  await guestPage.goto(`/join#code=${guestInvitation.code}`)
  await guestPage
    .getByRole('button', { name: 'Continue as guest pupil', exact: true })
    .click()
  await guestPage
    .getByRole('button', { name: 'Join classroom', exact: true })
    .click()
  await expect(
    guestPage.getByRole('heading', {
      name: 'Invitation classroom',
      exact: true,
    }),
  ).toBeVisible()
  await guestPage.reload()
  await expect(guestPage.getByText('You are enrolled.')).toBeVisible()
  await guest.close()
  await teacher.close()
  await pupil.close()
})
