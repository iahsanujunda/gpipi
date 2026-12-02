import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router'
import NewProgramSheet from '@/training/NewProgramSheet'
import TrainingNewProgramPage from '@/training/TrainingNewProgramPage'
import { renderWithProviders } from '@/test/renderWithProviders'

const mockStatus = vi.fn()
const mockSheets = vi.fn()
const mockPreview = vi.fn()
const mockCreate = vi.fn()
const mockConnect = vi.fn()

vi.mock('@/training/queries', () => ({
  useGoogleTrainingStatus: () => mockStatus(),
  useGoogleSheets: () => mockSheets(),
  useConnectGoogle: () => mockConnect(),
  useDisconnectGoogle: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePreviewProgramFromSheet: () => mockPreview(),
  useCreateProgramFromSheet: () => mockCreate(),
}))

function mutation(value = null) {
  return { isPending: false, mutateAsync: vi.fn().mockResolvedValue(value) }
}

const preview = {
  spreadsheetTitle: 'Running Strength M3',
  proposedName: 'Running Strength M3',
  weekNumbers: [1, 2, 3, 4],
  tabs: [
    { googleSheetId: 101, title: 'Full Body 1', hasWeeks: true, proposedInclude: true, proposedWorkoutName: 'Full Body 1', carriedOver: true },
    { googleSheetId: 102, title: 'Full Body 2', hasWeeks: true, proposedInclude: true, proposedWorkoutName: 'Lower Body', carriedOver: true },
    { googleSheetId: 103, title: 'Macro Check In', hasWeeks: true, proposedInclude: false, proposedWorkoutName: 'Macro Check In', carriedOver: false },
  ],
}

function ShowState() {
  const location = useLocation()
  return <p>{`Opened ${location.pathname} with token ${location.state?.selectionToken}`}</p>
}

describe('new program from a Sheet', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockStatus.mockReturnValue({ data: { configured: true, connected: true }, isPending: false, isError: false })
    mockSheets.mockReturnValue({
      data: { pages: [{ sheets: [{ selectionToken: 'token-m3', name: 'Running Strength M3', modifiedAt: '2026-12-02T00:00:00Z' }] }] },
      isPending: false,
      isError: false,
      hasNextPage: false,
    })
    mockPreview.mockReturnValue(mutation(preview))
    mockCreate.mockReturnValue(mutation({ id: 'program-3' }))
    mockConnect.mockReturnValue(mutation({ authorizationUrl: 'https://accounts.example/consent' }))
  })

  it('previews the chosen Sheet and opens the New program page with it', async () => {
    const user = userEvent.setup()
    const previewMutation = mutation(preview)
    mockPreview.mockReturnValue(previewMutation)

    renderWithProviders(
      <Routes>
        <Route path="training" element={<NewProgramSheet open onClose={vi.fn()} />} />
        <Route path="training/program/from-sheet" element={<ShowState />} />
      </Routes>,
      { route: '/training' },
    )

    const sheet = await screen.findByRole('dialog', { name: 'New program' })
    expect(within(sheet).getByText('Pick this month’s Sheet from your trainer.')).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Choose Running Strength M3' }))

    expect(previewMutation.mutateAsync).toHaveBeenCalledWith('token-m3')
    expect(await screen.findByText('Opened /training/program/from-sheet with token token-m3')).toBeInTheDocument()
  })

  it('asks to connect Google before listing Sheets, and offers a program without a Sheet', async () => {
    mockStatus.mockReturnValue({ data: { configured: true, connected: false }, isPending: false, isError: false })

    renderWithProviders(
      <Routes>
        <Route path="training" element={<NewProgramSheet open onClose={vi.fn()} />} />
      </Routes>,
      { route: '/training' },
    )

    const sheet = await screen.findByRole('dialog', { name: 'New program' })
    expect(within(sheet).getByRole('button', { name: 'Connect Google' })).toBeInTheDocument()
    expect(within(sheet).queryByRole('textbox', { name: 'Search Sheets' })).not.toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Create without a Sheet' })).toBeInTheDocument()
  })

  it('creates the program with every tab decided and lands on Training', async () => {
    const user = userEvent.setup()
    const create = mutation({ id: 'program-3' })
    mockCreate.mockReturnValue(create)

    renderWithProviders(
      <Routes>
        <Route path="training/program/from-sheet" element={<TrainingNewProgramPage />} />
        <Route path="training" element={<p>Training home</p>} />
      </Routes>,
      { route: { pathname: '/training/program/from-sheet', state: { selectionToken: 'token-m3', preview } } },
    )

    expect(screen.getByText('Running Strength M3 · 3 tabs · Weeks 1–4')).toBeInTheDocument()
    expect(screen.getByText('Same mapping as your current program')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /Program name/ })).toHaveValue('Running Strength M3')
    expect(screen.getByRole('textbox', { name: /Workout name for Full Body 2/ })).toHaveValue('Lower Body')
    expect(screen.queryByRole('textbox', { name: /Workout name for Macro Check In/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('switch', { name: 'Include Full Body 1 as a workout' }))
    await user.clear(screen.getByRole('textbox', { name: /Program name/ }))
    await user.type(screen.getByRole('textbox', { name: /Program name/ }), 'RS M3')
    await user.click(screen.getByRole('button', { name: 'Create program' }))

    expect(create.mutateAsync).toHaveBeenCalledWith({
      selectionToken: 'token-m3',
      name: 'RS M3',
      tabs: [
        { googleSheetId: 101, include: false, workoutName: null },
        { googleSheetId: 102, include: true, workoutName: 'Lower Body' },
        { googleSheetId: 103, include: false, workoutName: null },
      ],
    })
    expect(await screen.findByText('Training home')).toBeInTheDocument()
  })

  it('cannot create without an included, named workout', async () => {
    const user = userEvent.setup()

    renderWithProviders(
      <Routes><Route path="training/program/from-sheet" element={<TrainingNewProgramPage />} /></Routes>,
      { route: { pathname: '/training/program/from-sheet', state: { selectionToken: 'token-m3', preview } } },
    )

    await user.clear(screen.getByRole('textbox', { name: /Workout name for Full Body 2/ }))
    await user.click(screen.getByRole('switch', { name: 'Include Full Body 1 as a workout' }))
    expect(screen.getByRole('button', { name: 'Create program' })).toBeDisabled()
  })

  it('sends the member back to choose the Sheet when the page has no preview', () => {
    renderWithProviders(
      <Routes><Route path="training/program/from-sheet" element={<TrainingNewProgramPage />} /></Routes>,
      { route: '/training/program/from-sheet' },
    )

    expect(screen.getByText('Choose the Sheet again to start a new program.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Choose a Sheet' })).toHaveAttribute('href', '/training?newProgram=1')
  })
})
