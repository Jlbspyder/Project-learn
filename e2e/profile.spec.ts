import { test, expect } from '@playwright/test'
import { avatarFixture } from '../server/tests/avatar-fixture.js'

test('teacher uploads a private photo, previews and approves a mocked caricature, switches avatars and removes them', async ({
  page,
}) => {
  test.setTimeout(90000)
  await page.goto('/register')
  await page.getByLabel('Name', { exact: true }).fill('Synthetic teacher')
  await page
    .getByLabel('Email', { exact: true })
    .fill(`${crypto.randomUUID()}@profile.test`)
  await page.getByLabel('Password').fill('Profile-test-password!')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(
    page
      .getByRole('region', { name: 'Teacher profile' })
      .getByRole('link', { name: 'New lesson', exact: true }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Choose profile photo').setInputFiles({
    name: 'synthetic-adult.png',
    mimeType: 'image/png',
    buffer: await avatarFixture(),
  })
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click()
  await expect(
    page.getByRole('img', { name: 'Your uploaded photo', exact: true }),
  ).toBeVisible()
  const region = page.getByRole('region', { name: 'Your profile picture' })
  await expect(
    region.getByRole('heading', { name: 'Caricature', exact: true }),
  ).toHaveCount(0)
  await expect(
    region.getByRole('heading', { name: '3D character', exact: true }),
  ).toHaveCount(0)
  await region
    .getByLabel('Turn your photo into (optional)')
    .selectOption('CARICATURE')
  await region
    .getByRole('button', { name: 'Create caricature', exact: true })
    .click()
  await expect(
    region.getByRole('img', { name: 'Caricature preview', exact: true }),
  ).toBeVisible()
  await region
    .getByRole('button', { name: 'Use caricature', exact: true })
    .click()
  await expect(
    region.getByRole('button', { name: 'Use caricature', exact: true }),
  ).toHaveCount(0)
  const session = await (await page.request.get('/api/auth/me')).json()
  const privateState = await (
    await page.request.get('/api/profile/avatar')
  ).json()
  expect(privateState.kind).toBe('CARICATURE')
  expect(privateState.previewUrl).toBeNull()
  expect((await page.request.get(session.user.avatarUrl)).status()).toBe(200)
  await region
    .getByLabel('Turn your photo into (optional)')
    .selectOption('CHARACTER')
  await region
    .getByRole('button', { name: 'Create 3D character', exact: true })
    .click()
  await expect(
    region.getByRole('img', { name: '3D character preview', exact: true }),
  ).toBeVisible()
  await region
    .getByRole('button', { name: 'Use 3D character', exact: true })
    .click()
  await expect(
    region.getByRole('button', { name: 'Use 3D character', exact: true }),
  ).toHaveCount(0)
  for (const width of [390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    if (width <= 1024) {
      const intro = await page.locator('.profile-edit-intro').boundingBox()
      const content = await page.locator('.profile-edit-content').boundingBox()
      const form = await page
        .locator('.profile-edit-content > form')
        .boundingBox()
      expect(intro!.y + intro!.height).toBeLessThanOrEqual(content!.y)
      expect(form!.width).toBeCloseTo(content!.width, 0)
    }
    if (width <= 600) {
      const actions = await page
        .locator('.teacher-profile .actions')
        .boundingBox()
      const edit = await page
        .getByRole('button', { name: 'Edit', exact: true })
        .boundingBox()
      expect(edit!.x + edit!.width / 2).toBeCloseTo(
        actions!.x + actions!.width / 2,
        0,
      )
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await page.screenshot({
      path: `test-results/profile-picture-${width}.png`,
      fullPage: true,
      animations: 'disabled',
    })
  }
  await region.getByRole('button', { name: 'Use photo', exact: true }).click()
  await expect(
    region.getByRole('button', { name: 'Use photo', exact: true }),
  ).toHaveCount(0)
  await region
    .getByRole('button', { name: 'Use default avatar', exact: true })
    .click()
  await expect(
    region.getByRole('button', { name: 'Use default avatar', exact: true }),
  ).toBeDisabled()
  page.once('dialog', (dialog) => dialog.accept())
  await region
    .getByRole('button', { name: 'Remove all pictures', exact: true })
    .click()
  await expect(
    region.getByRole('img', { name: 'Your uploaded photo', exact: true }),
  ).toHaveCount(0)
  await page
    .getByLabel('Teaching subjects', { exact: true })
    .fill('maths, english, and science')
  await page.getByRole('button', { name: 'Save profile', exact: true }).click()
  await expect(
    page
      .getByRole('region', { name: 'Teacher profile' })
      .getByText('maths · english · science', { exact: true }),
  ).toBeVisible()
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await page.screenshot({
      path: `test-results/profile-header-${width}.png`,
      fullPage: true,
      animations: 'disabled',
    })
  }
})
