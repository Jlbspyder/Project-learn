import { test, expect, type BrowserContext } from '@playwright/test'
import { readFile } from 'node:fs/promises'

function textbookPDF() {
  const page = 'BT /F1 24 Tf 60 700 Td (Chapter 1: Our world) Tj ET'
  const secondPage = 'BT /F1 24 Tf 60 700 Td (Chapter 2: Living things) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${page.length} >>\nstream\n${page}\nendstream`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>',
    `<< /Length ${secondPage.length} >>\nstream\n${secondPage}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let output = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(output.length)
    output += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = output.length
  output += `xref\n0 8\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(output)
}

test('teachers and assigned pupils read PDF/Word/text and view images privately', async ({
  browser,
}) => {
  test.setTimeout(90000)
  const teacher = await browser.newContext(),
    pupil = await browser.newContext(),
    outsider = await browser.newContext()
  const register = async (
    context: BrowserContext,
    role: string,
    name: string,
  ) => {
    const response = await context.request.post('/api/auth/register', {
      headers: { Origin: 'http://localhost:5174' },
      data: {
        email: `${name}@reader.test`,
        password: 'Reader-test-password!',
        displayName: name,
        role,
        demoAcknowledged: true,
      },
    })
    expect(response.status()).toBe(201)
    return (await response.json()).csrfToken as string
  }
  const csrf = await register(teacher, 'TEACHER', 'reader-teacher')
  const pupilCsrf = await register(pupil, 'PUPIL', 'reader-pupil')
  await register(outsider, 'PUPIL', 'unassigned-reader')
  const headers = { Origin: 'http://localhost:5174', 'X-CSRF-Token': csrf }
  const create = async (path: string, data: object) => {
    const response = await teacher.request.post(`/api${path}`, {
      headers,
      data,
    })
    expect(response.status()).toBe(201)
    return response.json()
  }
  const subject = await create('/subjects', { name: 'Reading' })
  const classroom = await create('/classrooms', {
    name: 'Reading classroom',
    gradeBand: 'Demo',
  })
  const lesson = await create('/lessons', {
    title: 'Our reading book',
    subjectId: subject.id,
    gradeBand: 'Demo',
    notes: 'Read these approved materials.',
  })
  const files = [
    { name: 'textbook.pdf', mime: 'application/pdf', data: textbookPDF() },
    {
      name: 'lesson.doc',
      mime: 'application/msword',
      data: await readFile('server/tests/fixtures/test01.doc'),
    },
    {
      name: 'lesson.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      data: await readFile('server/tests/fixtures/test01.docx'),
    },
    {
      name: 'notes.txt',
      mime: 'text/plain',
      data: Buffer.from(
        'Chapter one\n\nThese are readable educational notes.\n<script>Text is never executed.</script>',
      ),
    },
    {
      name: 'diagram.png',
      mime: 'image/png',
      data: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5xkAAAAASUVORK5CYII=',
        'base64',
      ),
    },
  ]
  const ids: Record<string, string> = {}
  for (const file of files) {
    const response = await teacher.request.post(
      `/api/lessons/${lesson.id}/assets`,
      {
        headers: {
          ...headers,
          'Content-Type': file.mime,
          'X-File-Name': file.name,
        },
        data: file.data,
      },
    )
    expect(response.status(), await response.text()).toBe(201)
    ids[file.name] = (await response.json()).id
  }
  const draft = await (
    await teacher.request.get(`/api/lessons/${lesson.id}`)
  ).json()
  const version = await create(`/lessons/${lesson.id}/publish`, {
    revision: draft.revision,
  })
  const assignment = await create(`/lessons/${lesson.id}/assign`, {
    classroomId: classroom.id,
    versionId: version.id,
  })
  const invitation = await create(`/classrooms/${classroom.id}/invitations`, {
    expiresInHours: 24,
    usageLimit: 1,
  })
  expect(
    (
      await pupil.request.post('/api/enrollments', {
        headers: { Origin: 'http://localhost:5174', 'X-CSRF-Token': pupilCsrf },
        data: { code: invitation.code },
      })
    ).status(),
  ).toBe(201)
  const teacherPage = await teacher.newPage(),
    pupilPage = await pupil.newPage()
  await teacherPage.goto(`/teacher/lessons/${lesson.id}/read`)
  await teacherPage
    .getByRole('link', { name: 'Read Lesson', exact: true })
    .last()
    .click()
  await expect(
    teacherPage.getByRole('article', { name: 'Document text' }),
  ).toContainText('Unicode characters')
  for (const name of ['lesson.doc', 'lesson.docx', 'notes.txt']) {
    await pupilPage.goto(`/pupil/lessons/${assignment.id}`)
    await pupilPage.locator('a[href="/materials/' + ids[name] + '" ]').click()
    await expect(
      pupilPage.getByRole('article', { name: 'Document text' }),
    ).toContainText(
      name === 'notes.txt'
        ? 'readable educational notes'
        : 'Unicode characters',
    )
    await pupilPage.getByLabel('Reader options', { exact: true }).click()
    await expect(
      pupilPage.getByRole('link', { name: 'Download original' }),
    ).toBeVisible()
    await expect(
      pupilPage.getByRole('link', { name: 'Open original in new tab' }),
    ).toHaveCount(0)
    await pupilPage
      .getByRole('combobox', { name: 'Text size' })
      .selectOption('24')
    await expect(
      pupilPage.getByRole('article', { name: 'Document text' }),
    ).toHaveCSS('font-size', '24px')
  }
  await pupilPage.goto(`/materials/${ids['diagram.png']}`)
  await expect
    .poll(() =>
      pupilPage
        .getByRole('img', { name: 'diagram.png' })
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(1)
  await pupilPage.getByLabel('Reader options', { exact: true }).click()
  await pupilPage
    .getByRole('combobox', { name: 'Image zoom' })
    .selectOption('150')
  await pupilPage.goto(`/materials/${ids['textbook.pdf']}`)
  await expect(
    pupilPage.getByRole('img', { name: 'PDF page 1', exact: true }),
  ).toHaveAttribute('data-rendered', 'true')
  await expect(pupilPage.locator('p.visually-hidden')).toContainText(
    'Chapter 1: Our world',
  )
  await pupilPage.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(
    pupilPage.getByRole('img', { name: 'PDF page 2', exact: true }),
  ).toHaveAttribute('data-rendered', 'true')
  await expect(pupilPage.locator('p.visually-hidden')).toContainText(
    'Chapter 2: Living things',
  )
  await pupilPage.getByRole('button', { name: 'Previous', exact: true }).click()
  for (const width of [320, 390, 820, 1280]) {
    await pupilPage.setViewportSize({ width, height: 900 })
    const navigation = pupilPage.getByRole('navigation', {
      name: 'Document page navigation',
    })
    // Capture together: PDF resize can move the whole footer between separate calls.
    const { previous, next, number } = await navigation.evaluate((element) => {
      const rect = (selector: string) => {
        const box = element.querySelector(selector)!.getBoundingClientRect()
        return { x: box.x, y: box.y, width: box.width, height: box.height }
      }
      return {
        previous: rect('button:first-child'),
        next: rect('button:last-child'),
        number: rect('.pdf-page-number'),
      }
    })
    await expect(navigation.locator('input')).toHaveCount(0)
    await expect(navigation.locator('.pdf-page-number')).toHaveText('1 of 2')
    expect(
      Math.abs(previous!.y + previous!.height / 2 - next!.y - next!.height / 2),
    ).toBeLessThan(2)
    expect(
      Math.abs(
        previous!.y + previous!.height / 2 - number!.y - number!.height / 2,
      ),
    ).toBeLessThan(2)
    expect(previous!.x + previous!.width).toBeLessThanOrEqual(number!.x)
    expect(number!.x + number!.width).toBeLessThan(next!.x)
    await expect
      .poll(() =>
        pupilPage.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      )
      .toBe(true)
    await pupilPage
      .getByRole('button', { name: 'Expand reader', exact: true })
      .click()
    await expect(
      pupilPage.getByRole('button', { name: 'Exit full screen', exact: true }),
    ).toBeVisible()
    await expect
      .poll(() =>
        pupilPage
          .locator('.reader-surface')
          .evaluate(
            (element) =>
              Math.round(element.getBoundingClientRect().width) === innerWidth,
          ),
      )
      .toBe(true)
    await pupilPage
      .getByRole('combobox', { name: 'PDF zoom' })
      .selectOption('0.75')
    await expect(
      pupilPage.getByRole('combobox', { name: 'PDF zoom' }).locator('option'),
    ).toHaveText(['75%', 'Fit width'])
    await expect(
      pupilPage.getByRole('img', { name: 'PDF page 1', exact: true }),
    ).toBeVisible()
    await expect(
      pupilPage.getByRole('article', { name: 'Enlarged PDF text' }),
    ).toHaveCount(0)
    await expect
      .poll(() =>
        pupilPage.locator('.pdf-page-scroll').evaluate((element) => {
          const page = element.querySelector('canvas')!
          return (
            Math.abs(
              page.getBoundingClientRect().width / element.clientWidth - 0.75,
            ) < 0.02
          )
        }),
      )
      .toBe(true)
    expect(
      await pupilPage
        .locator('.pdf-page-scroll')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true)
    expect(
      await pupilPage.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await pupilPage
      .getByRole('combobox', { name: 'PDF zoom' })
      .selectOption('1')
    await pupilPage
      .getByRole('button', { name: 'Exit full screen', exact: true })
      .click()
    await expect(pupilPage.locator('.reader-surface')).not.toHaveClass(
      /reader-expanded/,
    )
    await pupilPage.screenshot({
      path: `test-results/pdf-reader-${width}.png`,
      fullPage: true,
    })
  }
  const pdf = await pupil.request.get(
    `/api/assets/${ids['textbook.pdf']}/content?view=1`,
  )
  expect(pdf.status()).toBe(200)
  expect(pdf.headers()['content-disposition']).toMatch(/^inline/)
  expect(pdf.headers()['x-frame-options']).toBe('SAMEORIGIN')
  expect((await pdf.body()).equals(files[0].data)).toBe(true)
  await pupilPage.screenshot({
    path: 'test-results/pdf-reader.png',
    fullPage: true,
  })
  for (const id of Object.values(ids)) {
    expect((await outsider.request.get(`/api/assets/${id}`)).status()).toBe(404)
    expect(
      (await outsider.request.get(`/api/assets/${id}/content?view=1`)).status(),
    ).toBe(404)
    expect(
      (await outsider.request.get(`/api/assets/${id}/text`)).status(),
    ).toBe(404)
  }
  await teacher.close()
  await pupil.close()
  await outsider.close()
})
