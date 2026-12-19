import { test, expect } from '@playwright/test'
import { activityTypes } from '../server/tests/activities-fixture.js'

test('synthetic pupil completes and restores all Phase 4B activities on a small screen', async ({
  browser,
}) => {
  test.setTimeout(180000)
  const teacher = await browser.newContext()
  const pupil = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  const origin = 'http://localhost:5174'
  async function register(context: typeof teacher, role: string) {
    const response = await context.request.post('/api/auth/register', {
      headers: { Origin: origin },
      data: {
        email: `${crypto.randomUUID()}@activities-browser.test`,
        password: 'Synthetic-password!',
        displayName: 'Synthetic adult activity test',
        role,
        demoAcknowledged: true,
      },
    })
    expect(response.status()).toBe(201)
    return (await response.json()).csrfToken as string
  }
  const teacherCsrf = await register(teacher, 'TEACHER')
  const pupilCsrf = await register(pupil, 'PUPIL')
  async function post(
    path: string,
    data: object,
    context = teacher,
    token = teacherCsrf,
  ) {
    const response = await context.request.post(`/api${path}`, {
      headers: { Origin: origin, 'X-CSRF-Token': token },
      data,
    })
    expect(response.ok(), await response.text()).toBe(true)
    return response.json()
  }
  const subject = await post('/subjects', {
    name: 'Synthetic science and mathematics',
  })
  const classroom = await post('/classrooms', {
    name: 'Synthetic activity class',
    gradeBand: 'Primary 3',
  })
  const invitation = await post(`/classrooms/${classroom.id}/invitations`, {
    expiresInHours: 24,
    usageLimit: 2,
  })
  await post('/enrollments', { code: invitation.code }, pupil, pupilCsrf)
  const lesson = await post('/lessons', {
    title: 'Plants and equal groups',
    subjectId: subject.id,
    gradeBand: 'Primary 3',
    notes:
      'Plants grow from seeds. Roots take up water. Leaves help plants make food. A quarter is one of four equal parts. Six objects make three groups of two.',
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
  const edited = await teacher.request.put(
    `/api/knowledge/${knowledge.id}/content`,
    {
      headers: { Origin: origin, 'X-CSRF-Token': teacherCsrf },
      data: {
        revision: knowledge.revision,
        content: {
          summary: [
            {
              text: 'Plants grow from seeds.',
              sourceIds: [knowledge.sources[0].segments[0].id],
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
  await post(`/knowledge/${knowledge.id}/approve`, {
    revision: (await edited.json()).revision,
    acknowledgeWarnings: true,
  })
  let session = await post(
    `/assignments/${assignment.id}/tutor`,
    { mode: 'PRACTICE', demoAcknowledged: true },
    pupil,
    pupilCsrf,
  )
  const page = await pupil.newPage()
  for (const type of activityTypes) {
    session = await post(
      `/tutor/${session.id}/ask`,
      {
        question: `Activity ${type}`,
        requestId: crypto.randomUUID(),
        revision: session.revision,
      },
      pupil,
      pupilCsrf,
    )
    await post(
      `/tutor/${session.id}/interact`,
      {
        action: 'CONTINUE',
        requestId: crypto.randomUUID(),
        revision: session.revision,
      },
      pupil,
      pupilCsrf,
    )
    await page.goto(`/pupil/tutor/${session.id}`)
    await expect(
      page.getByRole('heading', {
        name:
          type === 'FRACTION_BUILD'
            ? 'Shade one of four equal parts.'
            : `Synthetic ${type} activity`,
      }),
    ).toBeVisible()
    if (type === 'MATCH' || type === 'SORT' || type === 'LABEL') {
      await page.getByLabel('Place Root', { exact: true }).selectOption('x')
      await page.getByLabel('Place Leaf', { exact: true }).selectOption('y')
    } else if (type === 'ORDER')
      await page.getByRole('button', { name: 'Move item 1 down' }).click()
    else if (type === 'BLANK')
      await page
        .getByLabel('Plants take up water through their ____.')
        .fill('roots')
    else if (type === 'FRACTION_BUILD') {
      await page.getByRole('slider', { name: 'Shaded parts' }).focus()
      await page.keyboard.press('ArrowRight')
    } else if (type === 'COUNT_GROUP')
      await page.getByRole('spinbutton', { name: 'Number of groups' }).fill('3')
    else if (type === 'REGION') {
      await page.getByRole('button', { name: 'Roots', exact: true }).click()
      await page.getByRole('button', { name: 'Leaves', exact: true }).click()
    } else await page.getByRole('button', { name: 'Add square' }).click()
    await page.getByRole('button', { name: 'Save activity progress' }).click()
    await expect(
      page.getByRole('button', { name: 'Save activity progress' }),
    ).toBeEnabled()
    const saved = await (
      await pupil.request.get(`/api/tutor/${session.id}`)
    ).json()
    expect(saved.current.activityState).toBeTruthy()
    await page.reload()
    await expect(
      page.getByRole('button', { name: 'Check', exact: true }),
    ).toBeEnabled()
    await page.screenshot({
      path: `test-results/activity-${type.toLowerCase()}-390.png`,
      fullPage: true,
    })
    await page.getByRole('button', { name: 'Check', exact: true }).click()
    await expect(
      page.getByRole('heading', {
        name:
          type === 'DRAW' || type === 'REGION'
            ? 'Exploration saved'
            : 'Well done!',
      }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(
      page.getByRole('heading', { name: 'One step further!' }),
    ).toBeVisible()
    session = await (await pupil.request.get(`/api/tutor/${session.id}`)).json()
  }
  const progress = await (
    await teacher.request.get(
      `/api/classrooms/${classroom.id}/progress?assignmentId=${assignment.id}`,
    )
  ).json()
  expect(progress.rows[0].practice.metrics.activityTypes).toHaveLength(9)
  expect(progress.rows[0].practice.metrics.explorationsCompleted).toBe(2)
  await teacher.close()
  await pupil.close()
})
