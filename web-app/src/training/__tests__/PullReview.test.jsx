import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PullReview from '@/training/PullReview'
import { renderWithProviders } from '@/test/renderWithProviders'

const exercises = [
  { id: 'rdl', name: 'DB romanian deadlift', aliases: [], inActiveProgram: true },
  { id: 'pallof', name: 'Pallof press', aliases: [], inActiveProgram: true },
  { id: 'hip', name: 'Barbell hip thrust', aliases: ['Hip thrust BB'], inActiveProgram: false },
]

function movement(address, name, extra = {}) {
  return {
    movement: name,
    movementAddress: address,
    executionTypeProposal: 'REPS',
    sets: '3',
    reps: '10',
    sourceCells: { movement: address },
    decision: null,
    exerciseId: null,
    executionType: null,
    rememberAsAlias: true,
    known: null,
    change: 'NEW',
    changedFields: [],
    ...extra,
  }
}

function importData(prescriptions, { previouslyPulled = true, removed = [] } = {}) {
  return {
    id: 'import-1',
    selectedWeekNumber: 5,
    tabs: [{
      importWeekId: 'week-1',
      tabTitle: 'Full Body 1',
      decision: 'WORKOUT',
      previouslyPulled,
      removed,
      groups: [{ label: 'STRAIGHT SET', labelAddress: 'A73', kind: 'STRAIGHT_SET', prescriptions }],
    }],
  }
}

const repull = importData([
  movement('A74', 'DB romanian deadlift', {
    sets: '4',
    decision: 'MATCH',
    exerciseId: 'rdl',
    executionType: 'REPS',
    known: { exerciseId: 'rdl', exerciseName: 'DB romanian deadlift', executionType: 'REPS', source: 'SAME_ROW' },
    change: 'CHANGED',
    changedFields: [{ field: 'sets', before: '3', after: '4' }],
  }),
  movement('A75', 'Hip thrust'),
  movement('A76', 'Pallof press', {
    exerciseId: 'pallof',
    known: { exerciseId: 'pallof', exerciseName: 'Pallof press', executionType: 'REPS', source: 'NAME' },
  }),
], { removed: [{ exerciseName: 'Dead bug', sets: '3', reps: '8' }] })

function renderReview(data) {
  const onAutosave = vi.fn().mockResolvedValue(null)
  const onApply = vi.fn()
  renderWithProviders(
    <PullReview applying={false} data={data} exercises={exercises} onApply={onApply} onAutosave={onAutosave} />,
  )
  return { onAutosave, onApply }
}

describe('PullReview', () => {
  it('shows only what changed and asks only about movements the app cannot identify', () => {
    renderReview(repull)

    const changes = screen.getByRole('region', { name: 'Changes from the Sheet' })
    expect(within(changes).getByRole('heading', { name: '4 changes from the Sheet' })).toBeInTheDocument()
    expect(within(changes).getByText('3')).toHaveStyle({ textDecoration: 'line-through' })
    expect(within(changes).getByText('Hip thrust')).toBeInTheDocument()
    expect(within(changes).getByText('Dead bug')).toBeInTheDocument()

    expect(screen.getByText('1 movement matches an exercise you already have')).toBeInTheDocument()
    const open = screen.getByRole('region', { name: 'Needs a decision' })
    expect(within(open).getAllByRole('article').map((card) => card.getAttribute('aria-label'))).toEqual(['Hip thrust', 'Pallof press'])
    expect(within(screen.getByRole('region', { name: 'Ready' })).getByText('DB romanian deadlift')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply Week 5 · 2 left' })).toBeDisabled()
  })

  it('accepts known matches in one tap, decides the rest with chips, and applies after a final save', async () => {
    const user = userEvent.setup()
    const { onAutosave, onApply } = renderReview(repull)

    await user.click(screen.getByRole('button', { name: 'Accept all' }))
    const hip = screen.getByRole('article', { name: 'Hip thrust' })
    await user.click(within(hip).getByRole('button', { name: 'New exercise' }))
    expect(within(hip).getByRole('textbox', { name: 'New exercise name' })).toHaveValue('Hip thrust')
    await user.click(within(hip).getByRole('button', { name: 'Reps · suggested' }))
    await user.click(screen.getByRole('button', { name: 'Apply Week 5' }))

    expect(onApply).toHaveBeenCalled()
    const prescriptions = onAutosave.mock.calls.at(-1)[0][0].groups[0].prescriptions
    expect(prescriptions.map((item) => [item.movement, item.decision, item.exerciseId, item.newExerciseName, item.executionType])).toEqual([
      ['DB romanian deadlift', 'MATCH', 'rdl', null, 'REPS'],
      ['Hip thrust', 'CREATE', null, 'Hip thrust', 'REPS'],
      ['Pallof press', 'MATCH', 'pallof', null, 'REPS'],
    ])
  })

  it('matches a movement to any exercise through search and saves decisions as they are made', async () => {
    const user = userEvent.setup()
    const { onAutosave } = renderReview(repull)

    await user.click(within(screen.getByRole('article', { name: 'Hip thrust' })).getByRole('button', { name: 'Search…' }))
    await user.type(await screen.findByRole('textbox', { name: 'Search exercises' }), 'thrust bb')
    await user.click(screen.getByRole('button', { name: /Barbell hip thrust/ }))

    const hip = await screen.findByRole('article', { name: 'Hip thrust' })
    expect(within(hip).getByRole('button', { name: 'Barbell hip thrust' })).toBeInTheDocument()
    expect(within(hip).getByRole('checkbox', { name: 'Remember “Hip thrust” as Barbell hip thrust' })).toBeChecked()
    await waitFor(() => expect(onAutosave).toHaveBeenCalled())
    const saved = onAutosave.mock.calls.at(-1)[0][0].groups[0].prescriptions[1]
    expect([saved.decision, saved.exerciseId, saved.executionType]).toEqual(['MATCH', 'hip', null])
  })

  it('says when a re-pulled week matches the Sheet and applies on Done', async () => {
    const user = userEvent.setup()
    const unchanged = importData([
      movement('A74', 'DB romanian deadlift', {
        decision: 'MATCH',
        exerciseId: 'rdl',
        executionType: 'REPS',
        known: { exerciseId: 'rdl', exerciseName: 'DB romanian deadlift', executionType: 'REPS', source: 'SAME_ROW' },
        change: 'UNCHANGED',
      }),
    ])
    const { onAutosave, onApply } = renderReview(unchanged)

    expect(screen.getByRole('heading', { name: 'Week 5 matches the Sheet' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Done' }))

    expect(onAutosave).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalled()
  })

  it('treats a first pull as all new without a change summary', () => {
    renderReview(importData([movement('A74', 'Goblet squat')], { previouslyPulled: false }))

    expect(screen.queryByRole('region', { name: 'Changes from the Sheet' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept all' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply Week 5 · 1 left' })).toBeDisabled()
  })
})
