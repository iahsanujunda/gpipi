import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExercisePicker from '@/training/ExercisePicker'
import { searchExercises } from '@/training/exerciseSearch'
import { renderWithProviders } from '@/test/renderWithProviders'

const exercises = [
  { id: 'rdl', name: 'Barbell RDL', aliases: ['Romanian deadlift'], inActiveProgram: true },
  { id: 'row', name: 'Seated cable row', aliases: [], inActiveProgram: true },
  { id: 'bent', name: 'Bent-over row', aliases: ['BB row'], inActiveProgram: false },
  { id: 'plank', name: 'Plank', aliases: [], inActiveProgram: false },
]

describe('searchExercises', () => {
  it('groups the active program first and sorts each group by name', () => {
    const result = searchExercises(exercises, '')

    expect(result.program.map((row) => row.exercise.name)).toEqual(['Barbell RDL', 'Seated cable row'])
    expect(result.others.map((row) => row.exercise.name)).toEqual(['Bent-over row', 'Plank'])
    expect(result.exact).toBe(false)
  })

  it('matches names and confirmed aliases, ignoring case and surrounding space', () => {
    const result = searchExercises(exercises, '  ROMANIAN ')

    expect(result.program).toEqual([{ exercise: exercises[0], alias: 'Romanian deadlift' }])
    expect(result.others).toEqual([])
  })

  it('treats an exact name or alias as already existing', () => {
    expect(searchExercises(exercises, 'plank').exact).toBe(true)
    expect(searchExercises(exercises, 'bb row').exact).toBe(true)
    expect(searchExercises(exercises, 'row').exact).toBe(false)
  })
})

describe('ExercisePicker', () => {
  function renderPicker(props = {}) {
    const onSelect = vi.fn()
    const onCreate = vi.fn()
    renderWithProviders(
      <ExercisePicker exercises={exercises} onClose={vi.fn()} onCreate={onCreate} onSelect={onSelect} open {...props} />,
    )
    return { onSelect, onCreate }
  }

  it('shows program exercises ahead of the rest and selects one', async () => {
    const user = userEvent.setup()
    const { onSelect } = renderPicker()

    const program = screen.getByRole('region', { name: 'This program' })
    expect(within(program).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Barbell RDL',
      'Seated cable row',
    ])
    expect(screen.getByRole('region', { name: 'Other exercises' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Plank' }))
    expect(onSelect).toHaveBeenCalledWith(exercises[3])
  })

  it('pins Create on top only when the search names nothing exactly', async () => {
    const user = userEvent.setup()
    const { onCreate } = renderPicker()
    const search = screen.getByRole('textbox', { name: 'Search exercises' })

    await user.type(search, 'BB row')
    expect(screen.queryByRole('button', { name: /Create/ })).not.toBeInTheDocument()
    expect(screen.getByText('Also “BB row”')).toBeInTheDocument()

    await user.clear(search)
    await user.type(search, ' row ')
    await user.click(screen.getByRole('button', { name: 'Create “row”' }))
    expect(onCreate).toHaveBeenCalledWith('row')
  })

  it('says when nothing matches', async () => {
    const user = userEvent.setup()
    renderPicker()

    await user.type(screen.getByRole('textbox', { name: 'Search exercises' }), 'hip thrust')

    expect(screen.getByText('No exercise matches “hip thrust”.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create “hip thrust”' })).toBeInTheDocument()
  })
})
