import { test, expect, type Page } from '@playwright/test'

async function register(page: Page) {
  await page.goto('/register')
  await page.getByLabel('Name', { exact: true }).fill('Library teacher')
  await page
    .getByLabel('Email', { exact: true })
    .fill(`${crypto.randomUUID()}@library.test`)
  await page.getByLabel('Password').fill('Library-test-password!')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Library teacher', exact: true }),
  ).toBeVisible()
}
async function screenshot(page: Page, name: string) {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await page.screenshot({
      path: `test-results/redesign-${name}-${width}.png`,
      fullPage: true,
      animations: 'disabled',
    })
  }
}

test('teacher creates a subject and private written lesson without classrooms, edits profile, plans a syllabus and creates from a topic', async ({
  page,
}) => {
  test.setTimeout(90000)
  await register(page)
  await expect(page.getByText('0 classrooms', { exact: true })).toBeVisible()
  await expect(page.getByText('0 lessons', { exact: true })).toBeVisible()
  await screenshot(page, 'home')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page
    .getByLabel('Designation', { exact: true })
    .fill('Primary school teacher')
  await page.getByLabel('Teaching subjects').fill('Basic Science')
  await page.getByRole('button', { name: 'Save profile', exact: true }).click()
  await expect(
    page.getByText('Primary school teacher', { exact: true }),
  ).toBeVisible()
  await page
    .getByRole('link', { name: 'Create your first lesson', exact: true })
    .click()
  await expect(page.getByLabel('Classroom', { exact: true })).toHaveCount(0)
  await page.getByLabel('Subject name', { exact: true }).fill('Basic Science')
  await page.getByLabel('Lesson title').fill('Parts of a plant')
  await page.getByLabel('Lesson title').focus()
  await page.keyboard.press('Tab')
  await expect(
    page.getByRole('combobox', { name: 'Class level', exact: true }),
  ).toBeFocused()
  await page
    .getByRole('combobox', { name: 'Class level', exact: true })
    .selectOption('Primary 3')
  await page
    .getByLabel('Teaching text')
    .fill('Plants have roots, stems and leaves.')
  await page.reload()
  await expect(page.getByLabel('Teaching text')).toHaveValue(
    'Plants have roots, stems and leaves.',
  )
  await screenshot(page, 'create')
  await page.getByRole('button', { name: 'Save lesson', exact: true }).click()
  await expect(page).toHaveURL(/\/lessons\/[a-f\d]{24}\/edit/)
  const lessonId = page.url().match(/lessons\/([a-f\d]{24})/)![1]
  const processing = await (
    await page.request.get(`/api/lessons/${lessonId}/processing`)
  ).json()
  expect(processing.jobs).toHaveLength(0)
  const saved = await (
    await page.request.get(`/api/lessons/${lessonId}`)
  ).json()
  expect(saved.status).toBe('DRAFT')
  expect(saved.versions).toHaveLength(0)
  await page.goto('/teacher/lessons')
  await page.reload()
  await expect(
    page.getByRole('link', { name: 'Parts of a plant', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('1 lesson', { exact: true })).toBeVisible()
  await page.getByLabel('Search lessons').fill('absent')
  await expect(
    page.getByText('No matching lessons. Try changing your filters.'),
  ).toBeVisible()
  await page.getByLabel('Search lessons').fill('plant')
  await expect(
    page.getByRole('link', { name: 'Parts of a plant', exact: true }),
  ).toBeVisible()
  await screenshot(page, 'library')
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByRole('link', { name: 'Plan a syllabus', exact: true }).click()
  await page.getByText('Create syllabus', { exact: true }).first().click()
  await page
    .getByRole('combobox', { name: 'Subject', exact: true })
    .selectOption({ label: 'Basic Science' })
  await page
    .getByRole('combobox', { name: 'Class level', exact: true })
    .selectOption('Primary 3')
  await page
    .getByRole('button', { name: 'Create syllabus', exact: true })
    .click()
  await page.getByRole('button', { name: 'Add topic', exact: true }).click()
  await page.getByLabel('Topic 1', { exact: true }).fill('Plant parts')
  await page
    .getByLabel('Attach existing lesson')
    .selectOption({ label: 'Parts of a plant' })
  await page.getByRole('button', { name: 'Add topic', exact: true }).click()
  await page.getByLabel('Topic 2', { exact: true }).fill('Living things')
  await page
    .getByRole('button', { name: 'Move Living things up', exact: true })
    .focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Save topics', exact: true }).click()
  await expect(page.getByLabel('Topic 1', { exact: true })).toHaveValue(
    'Living things',
  )
  const syllabusId = await page.getByLabel('Your syllabuses').inputValue()
  await page.reload()
  await page.getByLabel('Your syllabuses').selectOption(syllabusId)
  await expect(page.getByLabel('Topic 1', { exact: true })).toHaveValue(
    'Living things',
  )
  await screenshot(page, 'syllabus')
  await page
    .getByRole('link', { name: 'Create lesson from topic', exact: true })
    .first()
    .click()
  await expect(page.getByLabel('Lesson title')).toHaveValue('Living things')
  await expect(
    page.getByRole('combobox', { name: 'Class level', exact: true }),
  ).toHaveValue('Primary 3')
  await page
    .getByLabel('Teaching text')
    .fill('Plants and animals are living things.')
  await page.getByRole('button', { name: 'Save lesson', exact: true }).click()
  await expect(page).toHaveURL(/\/lessons\/[a-f\d]{24}\/edit/)
  await page.goto('/teacher/lessons?view=syllabus')
  await page.getByLabel('Your syllabuses').selectOption(syllabusId)
  await expect(
    page.getByRole('link', { name: 'Living things', exact: true }),
  ).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await page
    .getByRole('button', { name: 'Remove topic', exact: true })
    .first()
    .click()
  await page.getByRole('button', { name: 'Save topics', exact: true }).click()
  await page.goto('/teacher/lessons')
  await expect(
    page.getByRole('link', { name: 'Living things', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Parts of a plant', exact: true }),
  ).toBeVisible()
})

test('combined written/upload/recorded sources survive mode changes and recoverable upload errors without duplicate drafts', async ({
  page,
  context,
}) => {
  test.setTimeout(90000)
  await context.grantPermissions(['microphone'])
  await register(page)
  await page
    .getByRole('link', { name: 'Create your first lesson', exact: true })
    .click()
  await page.getByLabel('Subject name', { exact: true }).fill('Science')
  await page.getByLabel('Lesson title').fill('Combined material')
  await page
    .getByRole('combobox', { name: 'Class level', exact: true })
    .selectOption('Primary 2')
  await page
    .getByLabel('Teaching text')
    .fill('Written source retained while switching modes.')
  await page.getByRole('button', { name: 'Record audio', exact: true }).click()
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
  await page
    .getByRole('button', { name: 'Upload material', exact: true })
    .click()
  await page.getByLabel('Upload material', { exact: true }).setInputFiles({
    name: 'Plants.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Additional original source.'),
  })
  await page.getByRole('button', { name: 'Write lesson', exact: true }).click()
  await expect(page.getByLabel('Teaching text')).toHaveValue(
    'Written source retained while switching modes.',
  )
  let uploads = 0
  await page.route('**/api/lessons/*/assets', async (route) => {
    if (route.request().method() === 'POST' && ++uploads === 2)
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { message: 'Synthetic upload interruption. Try again.' },
        }),
      })
    else await route.continue()
  })
  await page.getByRole('button', { name: 'Save lesson', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(
    'Some files could not be saved. Please try again.',
  )
  await expect(page.getByLabel('Teaching text')).toHaveValue(
    'Written source retained while switching modes.',
  )
  await page.getByRole('button', { name: 'Save lesson', exact: true }).click()
  await expect(page).toHaveURL(/\/lessons\/[a-f\d]{24}\/edit/)
  const lessons = await (await page.request.get('/api/lessons')).json()
  expect(lessons).toHaveLength(1)
  const saved = await (
    await page.request.get(`/api/lessons/${lessons[0].id}`)
  ).json()
  expect(saved.assets).toHaveLength(2)
  expect(saved.notes).toBe('Written source retained while switching modes.')
  expect(saved.status).toBe('DRAFT')
  expect(saved.versions).toHaveLength(0)
  expect(
    (
      await (
        await page.request.get(`/api/lessons/${saved.id}/processing`)
      ).json()
    ).jobs,
  ).toHaveLength(0)
})
