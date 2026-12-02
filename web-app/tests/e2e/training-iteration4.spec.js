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

test('the week strip pulls an unpulled Sheet week and hands an undecided tab to mapping', async ({ page }) => {
  const programId = '60000000-0000-0000-0000-000000000300'
  const importId = '70000000-0000-0000-0000-000000000003'
  let pullRequest = null

  await page.route(/\/api\/training(?:\?week=\d+)?$/, (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      program: { id: programId, name: 'Running Strength M3', note: null, startsOn: null, active: true },
      currentWeekNumber: null,
      selectedWeekNumber: 3,
      availableWeekNumbers: [1, 2],
      authoredWeekNumbers: [1, 2],
      resolvedWeekNumbers: [1, 2],
      sheetWeekNumbers: [1, 2, 3, 4, 5, 6, 7, 8],
      workouts: [],
    }),
  }))
  await page.route(`**/api/training/programs/${programId}/pulls`, async (route) => {
    pullRequest = await route.request().postDataJSON()
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ importId, weekNumber: 3, state: 'NEEDS_MAPPING', detail: 'Confirm Mobility for Week 3.' }),
    })
  })
  await page.route(`**/api/training/imports/${importId}`, (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      id: importId,
      programId,
      programName: 'Running Strength M3',
      spreadsheetTitle: 'Running Strength M3',
      selectedWeekNumber: 3,
      state: 'NEEDS_MAPPING',
      errorDetail: null,
      tabs: [],
    }),
  }))
  await page.route('**/api/training/google/status', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ configured: true, connected: true, requiresReconnect: false, connectedAt: '2026-12-02T00:00:00Z', missingConfiguration: [] }),
  }))

  await page.goto('/training')

  const strip = page.getByRole('navigation', { name: 'Weeks' })
  await expect(strip.getByRole('button', { name: 'Week 3, In Sheet' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { name: 'Week 3 isn’t in the app yet' })).toBeVisible()
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: 'Pull Week 3 from Sheet' }).click()

  await expect(page).toHaveURL(new RegExp(`/training/program/import/${importId}$`))
  await expect(page.getByText('Confirm Mobility for Week 3.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Load Week 3 details' })).toBeVisible()
  expect(pullRequest).toEqual({ weekNumber: 3, googleSheetId: null })
})

test('a re-pull shows only what changed, accepts known matches in one tap, and applies', async ({ page }) => {
  const importId = '70000000-0000-0000-0000-000000000005'
  const known = (id, name, source) => ({ exerciseId: id, exerciseName: name, executionType: 'REPS', source })
  const movement = (address, name, extra) => ({
    movement: name, movementAddress: address, executionTypeProposal: 'REPS', sets: '3', reps: '10',
    sourceCells: { movement: address }, decision: null, exerciseId: null, newExerciseName: null,
    executionType: null, rememberAsAlias: true, known: null, change: 'NEW', changedFields: [], ...extra,
  })
  let lastReview = null
  let applied = false

  await page.route(`**/api/training/imports/${importId}`, (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      id: importId,
      programId: '60000000-0000-0000-0000-000000000300',
      programName: 'Running Strength M3',
      spreadsheetTitle: 'Running Strength M3',
      selectedWeekNumber: 2,
      state: 'REVIEW',
      errorDetail: null,
      tabs: [{
        importWeekId: '71000000-0000-0000-0000-000000000005',
        googleSheetId: 101,
        tabTitle: 'Full Body 2',
        decision: 'WORKOUT',
        previouslyPulled: true,
        removed: [{ exerciseName: 'Dead bug', sets: '3', reps: '8' }],
        groups: [{
          label: 'STRAIGHT SET', labelAddress: 'A73', kind: 'STRAIGHT_SET',
          prescriptions: [
            movement('A74', 'DB Romanian deadlift', {
              load: '7-8 kg', decision: 'MATCH', exerciseId: 'e-rdl', executionType: 'REPS',
              known: known('e-rdl', 'DB Romanian deadlift', 'SAME_ROW'), change: 'CHANGED',
              changedFields: [{ field: 'load', before: '6-7 kg', after: '7-8 kg' }],
            }),
            movement('A75', 'Pallof press', { exerciseId: 'e-pallof', known: known('e-pallof', 'Pallof press', 'NAME') }),
            movement('A76', 'Banded pull apart', { sets: '3', reps: '15', rir: '2' }),
          ],
        }],
      }],
    }),
  }))
  await page.route('**/api/training/exercises', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify([
      { id: 'e-rdl', name: 'DB Romanian deadlift', demoUrl: null, aliases: [], inActiveProgram: true },
      { id: 'e-pallof', name: 'Pallof press', demoUrl: null, aliases: [], inActiveProgram: true },
    ]),
  }))
  await page.route('**/api/training/google/status', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ configured: true, connected: true, requiresReconnect: false, connectedAt: '2026-12-02T00:00:00Z', missingConfiguration: [] }),
  }))
  await page.route(`**/api/training/imports/${importId}/review`, async (route) => {
    lastReview = await route.request().postDataJSON()
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({}) })
  })
  await page.route(`**/api/training/imports/${importId}/apply`, (route) => {
    applied = true
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ weekNumber: 2 }) })
  })

  await page.goto(`/training/program/import/${importId}`)

  const changes = page.getByRole('region', { name: 'Changes from the Sheet' })
  await expect(changes.getByRole('heading', { name: '4 changes from the Sheet' })).toBeVisible()
  await expect(changes.getByText('7-8 kg')).toBeVisible()
  await expect(changes.getByText('Dead bug')).toBeVisible()
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: 'Accept all' }).click()
  const pullApart = page.getByRole('article', { name: 'Banded pull apart' })
  await pullApart.getByRole('button', { name: 'New exercise' }).click()
  await pullApart.getByRole('button', { name: 'Reps · suggested' }).click()
  await page.getByRole('button', { name: 'Apply Week 2', exact: true }).click()

  await expect(page).toHaveURL(/\/training\/weeks\/2$/)
  expect(applied).toBe(true)
  expect(lastReview.workouts[0].groups[0].prescriptions.map((item) => [item.movement, item.decision, item.executionType])).toEqual([
    ['DB Romanian deadlift', 'MATCH', 'REPS'],
    ['Pallof press', 'MATCH', 'REPS'],
    ['Banded pull apart', 'CREATE', 'REPS'],
  ])
})

test('finishing a Sheet-linked workout can go straight to the Sheet write preview', async ({ page }) => {
  const weekId = '62000000-0000-0000-0000-000000000002'
  const workoutId = '61000000-0000-0000-0000-000000000002'
  let status = 'IN_PROGRESS'
  let finished = false
  const detail = () => ({
    program: { id: '60000000-0000-0000-0000-000000000300', name: 'Running Strength M2', note: null, startsOn: null, active: true },
    currentWeekNumber: 2,
    weekId,
    weekNumber: 2,
    skipped: false,
    workoutId,
    workoutName: 'Full Body 1',
    workoutNote: null,
    session: { id: '63000000-0000-0000-0000-000000000002', performedOn: '2026-12-02', status, note: null, updatedAt: '2026-12-02T03:00:00Z', completedAt: status === 'COMPLETED' ? '2026-12-02T04:00:00Z' : null },
    sheet: { spreadsheetTitle: 'Running Strength M2', tabTitle: 'Full Body 1', sheetWeekImported: true },
    groups: [{
      position: 1, label: 'A', kind: 'STRAIGHT_SET',
      exercises: [{
        prescriptionId: '64000000-0000-0000-0000-000000000002', performedExerciseId: '65000000-0000-0000-0000-000000000002',
        position: 1, exerciseName: 'Barbell RDL', demoUrl: null, executionType: 'REPS',
        targetSets: '3', targetRest: null, targetReps: '10', targetLoad: '45 kg', targetRir: '3', targetTempo: null,
        targetNote: null, executionNote: null, sheetSetSlots: 3,
        sets: [1, 2, 3].map((setNumber) => ({ id: `s-${setNumber}`, setNumber, reps: 10, durationSeconds: null, load: '45', rir: 2, note: null })),
      }],
    }],
  })
  await page.route(`**/api/training/weeks/2/workouts/${workoutId}`, (route) => route.fulfill({
    contentType: 'application/json', body: JSON.stringify(detail()),
  }))
  await page.route(`**/api/training/weeks/${weekId}/finish`, (route) => {
    finished = true
    status = 'COMPLETED'
    return route.fulfill({ status: 204 })
  })
  await page.route('**/api/training/sessions/*/write*', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ state: 'NOT_WRITTEN', sessionId: '63000000-0000-0000-0000-000000000002', linkedSheetTitle: null, googleConnected: false }),
  }))

  await page.goto(`/training/weeks/2/workouts/${workoutId}`)
  await expect(page.getByText('Goes into the unlabelled columns after Set 3 in the Sheet, as you would type it by hand.')).toBeVisible()
  await page.getByRole('button', { name: 'Finish workout' }).click()

  const sheet = page.getByRole('dialog', { name: 'Finish workout' })
  await expect(sheet.getByText('Full Body 1 tab · Sheet Week 2 · from import')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await sheet.getByRole('button', { name: 'Finish & preview Sheet write' }).click()

  await expect(page).toHaveURL(new RegExp(`/training/weeks/2/workouts/${workoutId}/write$`))
  expect(finished).toBe(true)
})
