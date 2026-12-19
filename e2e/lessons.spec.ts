import { test, expect, type Page } from '@playwright/test'

async function register(page: Page, email: string, role: string) {
  await page.goto('/register')
  await page.getByLabel('Name', { exact: true }).fill(email.split('@')[0])
  await page.getByLabel('Account', { exact: true }).selectOption(role)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password').fill('Browser-lesson-password!')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(
    page.getByRole('heading', {
      name: role === 'TEACHER' ? email.split('@')[0] : 'Learning dashboard',
    }),
  ).toBeVisible()
}
function wav() {
  const bytes = Buffer.alloc(44 + 8000 * 2 * 30)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8000, 24)
  bytes.writeUInt32LE(16000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(bytes.length - 44, 40)
  return bytes
}
test('teacher records and uploads English/science lessons; pupil plays and independently resumes both', async ({
  browser,
}) => {
  test.setTimeout(180000)
  const teacherContext = await browser.newContext({
    permissions: ['microphone'],
  })
  const pupilContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  const teacher = await teacherContext.newPage(),
    pupil = await pupilContext.newPage()
  await register(teacher, 'media-teacher@demo.learn', 'TEACHER')
  const session = await (
    await teacherContext.request.get('/api/auth/me')
  ).json()
  const headers = {
    Origin: 'http://localhost:5174',
    'X-CSRF-Token': session.csrfToken,
  }
  const create = async (path: string, data: object) => {
    const response = await teacherContext.request.post(`/api${path}`, {
      headers,
      data,
    })
    expect(response.status()).toBe(201)
    return response.json()
  }
  const classroom = await create('/classrooms', {
    name: 'Media classroom',
    gradeBand: 'Demo',
  })
  const invite = await create(`/classrooms/${classroom.id}/invitations`, {
    expiresInHours: 24,
    usageLimit: 1,
  })
  for (const name of ['English', 'Science']) await create('/subjects', { name })
  for (const name of ['English', 'Science']) {
    await teacher.getByRole('link', { name: 'Lessons', exact: true }).click()
    await expect(
      teacher.getByRole('heading', { name: 'Create lesson', exact: true }),
    ).toHaveCount(0)
    if (name === 'Science') {
      for (const width of [1280, 390]) {
        await teacher.setViewportSize({ width, height: 900 })
        await teacher.screenshot({
          path: `test-results/lesson-library-${width}.png`,
          fullPage: true,
        })
        expect(
          await teacher.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true)
      }
      await teacher.setViewportSize({ width: 1280, height: 900 })
    }
    await teacher
      .getByRole('button', {
        name: 'Create lesson',
        exact: true,
      })
      .click()
    const createForm = teacher
      .getByRole('heading', { name: 'Lesson details', exact: true })
      .locator('..')
    await createForm
      .getByRole('combobox', { name: 'Class level', exact: true })
      .selectOption('Primary 2')
    await createForm
      .getByRole('combobox', { name: 'Subject', exact: true })
      .selectOption({ label: name })
    await createForm.getByLabel('Lesson title').fill(`${name} recording lesson`)
    await expect(createForm.getByLabel('Learning objectives')).toHaveCount(0)
    await expect(createForm.getByLabel('Lesson notes')).toHaveCount(0)
    await expect(createForm.getByLabel('Teacher instructions')).toHaveCount(0)
    await createForm
      .getByRole('button', { name: 'Save lesson', exact: true })
      .click()
    await expect(
      teacher.getByRole('heading', { name: `${name} recording lesson` }),
    ).toBeVisible()
    const lessonId = teacher.url().match(/lessons\/([a-f\d]{24})/)![1]
    await teacher.goto(`/teacher/lessons/${lessonId}/advanced`)
    await teacher
      .getByLabel('Upload audio or supporting material')
      .setInputFiles({
        name: `${name}.wav`,
        mimeType: 'audio/wav',
        buffer: wav(),
      })
    if (name === 'English') {
      await teacher.route(
        '**/api/lessons/*/assets',
        (route) =>
          route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              error: { message: 'Temporary upload failure' },
            }),
          }),
        { times: 1 },
      )
      await teacher
        .getByRole('button', { name: 'Upload selected file' })
        .click()
      await expect(teacher.getByRole('alert')).toContainText(
        'An error occurred. Please try again.',
      )
    }
    const savedUpload = teacher.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/lessons/${lessonId}/assets`) &&
        response.request().method() === 'POST' &&
        response.status() === 201,
    )
    await teacher.getByRole('button', { name: 'Upload selected file' }).click()
    await savedUpload
    await expect(
      teacher.getByRole('heading', {
        name: name.charAt(0).toUpperCase() + name.slice(1),
        exact: true,
      }),
    ).toBeVisible()
    if (name === 'Science') {
      await teacher
        .getByRole('button', { name: 'Start recording', exact: true })
        .click()
      await expect(
        teacher.getByText('Recording in progress', { exact: true }),
      ).toBeVisible()
      await teacher
        .getByRole('button', { name: 'Pause recording', exact: true })
        .click()
      await expect(
        teacher.getByText('Recording paused', { exact: true }),
      ).toBeVisible()
      await teacher
        .getByRole('button', { name: 'Resume recording', exact: true })
        .click()
      // Wait for a MediaRecorder chunk, not a mocked recorder implementation.
      await teacher.waitForTimeout(1500)
      await teacher
        .getByRole('button', { name: 'Stop recording', exact: true })
        .click()
      await expect(teacher.getByLabel('Preview recording')).toBeVisible()
      await teacher
        .getByRole('button', { name: 'Save recording', exact: true })
        .click()
      await expect(
        teacher.getByRole('heading', { name: 'Teacher-recording' }),
      ).toBeVisible()
      const capturePlayer = teacher.getByRole('region', {
        name: 'teacher-recording.webm',
        exact: true,
      })
      const capturedAudio = teacher.getByLabel('Play teacher-recording.webm', {
        exact: true,
      })
      await expect
        .poll(() =>
          capturedAudio.evaluate(
            (element: HTMLAudioElement) => element.readyState,
          ),
        )
        .toBeGreaterThan(0)
      await capturedAudio.evaluate(async (element: HTMLAudioElement) => {
        await element.play()
      })
      await expect
        .poll(() =>
          capturedAudio.evaluate(
            (element: HTMLAudioElement) => element.currentTime,
          ),
        )
        .toBeGreaterThan(0)
      await capturedAudio.evaluate((element: HTMLAudioElement) =>
        element.pause(),
      )
      await expect(capturePlayer.getByLabel('Seek recording')).toBeEnabled()
    }
    await teacher
      .getByRole('button', { name: 'Publish saved draft', exact: true })
      .click()
    await expect(teacher.getByLabel('Published version')).toBeVisible()
    await teacher
      .getByRole('combobox', { name: 'Classroom', exact: true })
      .selectOption(classroom.id)
    await teacher
      .getByRole('button', { name: 'Assign lesson', exact: true })
      .click()
    await expect(
      teacher
        .getByRole('status')
        .filter({ hasText: 'Saved successfully.' })
        .last(),
    ).toBeVisible()
  }
  await register(pupil, 'media-pupil@demo.learn', 'PUPIL')
  await pupil.getByLabel('Teacher invitation code').fill(invite.code)
  await pupil
    .getByRole('button', { name: 'Join classroom', exact: true })
    .click()
  for (const [name, position] of [
    ['English', 6],
    ['Science', 11],
  ] as const) {
    await pupil
      .getByRole('link', { name: `${name} recording lesson`, exact: true })
      .click()
    const audio = pupil.getByLabel(`Play ${name}.wav`, { exact: true })
    await expect(
      pupil.getByRole('heading', { name: 'About this lesson', exact: true }),
    ).toHaveCount(0)
    await expect(
      pupil.getByRole('heading', { name: 'Listen & learn', exact: true }),
    ).toHaveCount(0)
    await expect(
      pupil.getByRole('heading', {
        name: 'Lesson notes & materials',
        exact: true,
      }),
    ).toHaveCount(0)
    const material = await pupil
      .getByRole('region', { name: 'Lesson material', exact: true })
      .boundingBox()
    const explore = await pupil
      .getByRole('heading', { name: 'Explore this lesson', exact: true })
      .boundingBox()
    expect(material!.y + material!.height).toBeLessThan(explore!.y)
    await expect
      .poll(() =>
        audio.evaluate((element: HTMLAudioElement) => element.readyState),
      )
      .toBeGreaterThan(0)
    await audio.evaluate(async (element: HTMLAudioElement) => {
      await element.play()
    })
    await expect
      .poll(() =>
        audio.evaluate((element: HTMLAudioElement) => element.currentTime),
      )
      .toBeGreaterThan(0)
    await audio.evaluate((element: HTMLAudioElement, seconds) => {
      element.pause()
      element.currentTime = seconds
    }, position)
    for (const width of [390, 820, 1280]) {
      await pupil.setViewportSize({ width, height: 900 })
      const slider = pupil
        .getByRole('slider', { name: 'Seek recording' })
        .first()
      await expect
        .poll(async () => Number(await slider.inputValue()))
        .toBeCloseTo(position, 0)
      const geometry = await slider.evaluate((element: HTMLInputElement) => {
        const rect = element.getBoundingClientRect()
        return {
          width: rect.width,
          left: rect.left,
          right: rect.right,
          viewport: innerWidth,
          padding: getComputedStyle(element).paddingLeft,
        }
      })
      expect(geometry.width).toBeGreaterThan(100)
      expect(geometry.left).toBeGreaterThanOrEqual(0)
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport)
      expect(geometry.padding).toBe('0px')
    }
    await expect(
      pupil
        .getByRole('status')
        .filter({ hasText: 'Listening position saved' })
        .first(),
    ).toBeVisible()
    await expect(pupil.getByLabel('Playback speed')).toHaveCount(0)
    expect(
      await audio.evaluate((element: HTMLAudioElement) => element.playbackRate),
    ).toBe(1)
    await pupil.reload()
    await expect
      .poll(() =>
        audio.evaluate((element: HTMLAudioElement) =>
          Math.round(element.currentTime),
        ),
      )
      .toBe(position)
    expect(
      await pupil.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await pupil.getByRole('link', { name: 'Back to dashboard' }).click()
  }
  // Returning to English after Science must restore English's own position.
  await pupil
    .getByRole('link', { name: 'English recording lesson', exact: true })
    .click()
  await expect
    .poll(() =>
      pupil
        .getByLabel('Play English.wav', { exact: true })
        .evaluate((element: HTMLAudioElement) =>
          Math.round(element.currentTime),
        ),
    )
    .toBe(6)
  await pupil.screenshot({
    path: 'test-results/phase-2-mobile.png',
    fullPage: true,
  })
  await teacher.screenshot({
    path: 'test-results/phase-2-editor.png',
    fullPage: true,
  })
  await teacherContext.close()
  await pupilContext.close()
})
