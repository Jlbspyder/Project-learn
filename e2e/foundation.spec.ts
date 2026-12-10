import { test, expect, type Page } from '@playwright/test'

async function register(page: Page, email: string, role: string) {
  await page.goto('/register')
  await page.getByLabel('Name', { exact: true }).fill(email.split('@')[0])
  await page.getByLabel('Account', { exact: true }).selectOption(role)
  await page
    .getByLabel('Email', { exact: true })
    .fill(email.replace('@', `+${crypto.randomUUID()}@`))
  await page.getByLabel('Password').fill('Browser-demo-password!')
  await page.getByLabel('I am an adult').check()
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(
    page.getByRole('heading', {
      name: role === 'TEACHER' ? email.split('@')[0] : 'Learning dashboard',
    }),
  ).toBeVisible()
}

test('teacher creates two subjects and a classroom; pupil joins, reloads and loses access after removal', async ({
  browser,
}) => {
  const teacherContext = await browser.newContext()
  const pupilContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  const teacher = await teacherContext.newPage()
  const pupil = await pupilContext.newPage()
  await register(teacher, 'browser-teacher@demo.learn', 'TEACHER')
  await expect(
    teacher.getByRole('link', { name: 'Subjects', exact: true }),
  ).toHaveCount(0)
  await teacher.goto('/teacher/subjects')
  await expect(teacher).toHaveURL(/\/teacher\/lessons\?subjects=manage$/)
  const savedLessons = teacher
    .getByRole('heading', { name: 'Saved lessons', exact: true })
    .locator('..')
  await expect(savedLessons.locator('.subject-tools')).toHaveCount(0)
  await expect(
    teacher.locator('.subject-management > .subject-tools'),
  ).toBeVisible()
  await teacher.getByText('New subject', { exact: true }).click()
  const createSubject = teacher.locator('.subject-create form')
  for (const name of ['English', 'Science']) {
    await createSubject.getByLabel('Subject name').fill(name)
    await createSubject.getByRole('button', { name: 'Create subject' }).click()
    await expect(
      teacher
        .getByRole('combobox', { name: 'Filter by subject', exact: true })
        .locator('option:checked'),
    ).toHaveText(name)
  }
  const filter = teacher.getByRole('combobox', {
    name: 'Filter by subject',
    exact: true,
  })
  await filter.selectOption({ label: 'English' })
  const editor = teacher.locator('.subject-tools > form')
  await editor.getByLabel('Subject description').fill('Reading and writing')
  await editor
    .getByRole('button', { name: 'Save subject', exact: true })
    .click()
  await expect(editor.getByLabel('Subject description')).toHaveValue(
    'Reading and writing',
  )
  const currentSession = await (
    await teacherContext.request.get('/api/auth/me')
  ).json()
  await teacherContext.request.post('/api/lessons', {
    headers: {
      Origin: 'http://localhost:5174',
      'X-CSRF-Token': currentSession.csrfToken,
    },
    data: {
      subjectId: await filter.inputValue(),
      title: 'English reading',
      gradeBand: 'Primary 2',
      notes: 'Read with care.',
    },
  })
  await filter.selectOption({ label: 'Science' })
  await expect(
    teacher.getByRole('link', { name: 'English reading', exact: true }),
  ).toHaveCount(0)
  await filter.selectOption({ label: 'English' })
  await expect(
    teacher.getByRole('link', { name: 'English reading', exact: true }),
  ).toBeVisible()
  await expect(
    teacher.getByRole('heading', { name: 'Create subject', exact: true }),
  ).toHaveCount(0)
  for (const width of [1280, 390]) {
    await teacher.setViewportSize({ width, height: 900 })
    expect(
      await teacher.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await teacher.screenshot({
      path: `test-results/subjects-${width}.png`,
      fullPage: true,
    })
  }
  if (
    await teacher.getByRole('button', { name: 'Open navigation' }).isVisible()
  )
    await teacher.getByRole('button', { name: 'Open navigation' }).click()
  await teacher.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await teacher
    .getByRole('navigation', { name: 'Teaching workspace' })
    .getByRole('link', { name: 'Classes', exact: true })
    .click()
  await teacher.getByLabel('Classroom name').fill('Browser classroom')
  await teacher.getByLabel('Grade / age band').fill('Demo ages 10–12')
  await teacher.getByRole('button', { name: 'Create classroom' }).click()
  await expect(
    teacher.getByRole('heading', { name: 'Browser classroom' }),
  ).toBeVisible()
  const classroomUrl = teacher.url()
  await teacher
    .getByRole('navigation', { name: 'Classroom sections' })
    .getByRole('link', { name: 'Pupils', exact: true })
    .click()
  await teacher.getByRole('button', { name: 'Generate invitation' }).click()
  const code = await teacher.locator('code').innerText()
  expect(code).toMatch(/^[A-F\d]{24}$/)
  await register(pupil, 'browser-pupil@demo.learn', 'PUPIL')
  await pupil.getByLabel('Teacher invitation code').fill(code)
  await pupil.getByRole('button', { name: 'Join classroom' }).click()
  await expect(
    pupil.getByRole('heading', { name: 'Browser classroom' }),
  ).toBeVisible()
  await pupil.reload()
  await expect(pupil.getByText('You are enrolled.')).toBeVisible()
  expect(
    await pupil.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  await teacher.reload()
  await expect(
    teacher.getByRole('button', { name: 'Remove browser-pupil' }),
  ).toBeVisible()
  await teacher.getByRole('button', { name: 'Remove browser-pupil' }).click()
  await expect(teacher.getByText('No pupils enrolled yet.')).toBeVisible()
  await pupil.reload()
  await expect(pupil.getByRole('alert')).toContainText(
    'This item is unavailable.',
  )
  await pupil.getByRole('button', { name: 'Open navigation' }).click()
  await pupil.getByRole('button', { name: 'Open account menu' }).click()
  await pupil.getByRole('button', { name: 'Sign out' }).click()
  await expect(
    pupil.getByRole('heading', { name: /Make every lesson/ }),
  ).toBeVisible()
  await pupil.goto(classroomUrl.replace('/teacher/', '/pupil/'))
  await expect(pupil.getByRole('alert')).toContainText(
    'This item is unavailable.',
  )
  await teacherContext.close()
  await pupilContext.close()
})
