import { expect, test } from '@playwright/test'

async function expectNoHorizontalOverflow(page) {
  await expect.poll(() => page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))).toEqual({
    clientWidth: page.viewportSize().width,
    scrollWidth: page.viewportSize().width,
  })
}

test('a new month starts from its Sheet: pick it, decide tabs once, land on the new program', async ({ page }) => {
  const newProgramId = '60000000-0000-0000-0000-000000000300'
  let created = null
  let activeProgram = { id: '60000000-0000-0000-0000-000000000200', name: 'Running Strength M2', note: null, startsOn: null, active: true }

  await page.route(/\/api\/training(?:\?week=\d+)?$/, (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      program: activeProgram,
      currentWeekNumber: 1,
      selectedWeekNumber: 1,
      availableWeekNumbers: [1],
      workouts: [],
    }),
  }))
  await page.route('**/api/training/google/status', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ configured: true, connected: true, requiresReconnect: false, connectedAt: '2026-11-01T00:00:00Z', missingConfiguration: [] }),
  }))
  await page.route('**/api/training/google/sheets*', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      sheets: [
        { selectionToken: 'token-m3', name: 'Running Strength M3', modifiedAt: '2026-12-02T00:00:00Z' },
        { selectionToken: 'token-m2', name: 'Running Strength M2', modifiedAt: '2026-11-01T00:00:00Z' },
      ],
      nextPageToken: null,
    }),
  }))
  await page.route('**/api/training/programs/from-sheet/preview', async (route) => {
    expect(await route.request().postDataJSON()).toEqual({ selectionToken: 'token-m3' })
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        spreadsheetTitle: 'Running Strength M3',
        proposedName: 'Running Strength M3',
        weekNumbers: [1, 2, 3, 4],
        tabs: [
          { googleSheetId: 101, title: 'Full Body 1', hasWeeks: true, proposedInclude: true, proposedWorkoutName: 'Full Body 1', carriedOver: true },
          { googleSheetId: 102, title: 'Full Body 2', hasWeeks: true, proposedInclude: true, proposedWorkoutName: 'Full Body 2', carriedOver: true },
          { googleSheetId: 103, title: 'Warming Up', hasWeeks: false, proposedInclude: false, proposedWorkoutName: 'Warming Up', carriedOver: true },
          { googleSheetId: 104, title: 'Macro Check In', hasWeeks: true, proposedInclude: false, proposedWorkoutName: 'Macro Check In', carriedOver: true },
        ],
      }),
    })
  })
  await page.route('**/api/training/programs/from-sheet', async (route) => {
    created = await route.request().postDataJSON()
    activeProgram = { id: newProgramId, name: created.name, note: null, startsOn: null, active: true }
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: newProgramId }) })
  })

  await page.goto('/training')
  await expect(page.getByRole('heading', { name: 'Running Strength M2' })).toBeVisible()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('button', { name: 'New program' }).click()

  const sheet = page.getByRole('dialog', { name: 'New program' })
  await expect(sheet.getByText('Pick this month’s Sheet from your trainer.')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await sheet.getByRole('button', { name: 'Choose Running Strength M3' }).click()

  await expect(page).toHaveURL(/\/training\/program\/from-sheet$/)
  await expect(page.getByRole('heading', { name: 'New program' })).toBeVisible()
  await expect(page.getByText('Running Strength M3 · 4 tabs · Weeks 1–4')).toBeVisible()
  await expect(page.getByLabel('Program name')).toHaveValue('Running Strength M3')
  await expect(page.getByRole('switch', { name: 'Include Full Body 1 as a workout' })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Include Warming Up as a workout' })).not.toBeChecked()
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'Create program' }).click()

  await expect(page).toHaveURL(/\/training\/weeks\/1$/)
  await expect(page.getByRole('heading', { name: 'Running Strength M3' })).toBeVisible()
  expect(created).toEqual({
    selectionToken: 'token-m3',
    name: 'Running Strength M3',
    tabs: [
      { googleSheetId: 101, include: true, workoutName: 'Full Body 1' },
      { googleSheetId: 102, include: true, workoutName: 'Full Body 2' },
      { googleSheetId: 103, include: false, workoutName: null },
      { googleSheetId: 104, include: false, workoutName: null },
    ],
  })
})

test('returning from Google consent reopens the New program sheet', async ({ page }) => {
  await page.route(/\/api\/training(?:\?week=\d+)?$/, (route) => route.fulfill({ status: 204 }))
  await page.route('**/api/training/google/status', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ configured: true, connected: true, requiresReconnect: false, connectedAt: '2026-12-02T00:00:00Z', missingConfiguration: [] }),
  }))
  await page.route('**/api/training/google/sheets*', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ sheets: [], nextPageToken: null }),
  }))

  await page.goto('/training?google=connected')

  const sheet = page.getByRole('dialog', { name: 'New program' })
  await expect(sheet.getByText('No Google Sheets found.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Close new program' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page).toHaveURL(/\/training$/)
  await expect(page.getByRole('heading', { name: 'No Active Program' })).toBeVisible()
})
