import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import FundingEditor from '@/wallets/FundingEditor'
import { renderWithProviders } from '@/test/renderWithProviders'

describe('FundingEditor', () => {
  it('requires an explicit date and submits the selected expense ids directly', async () => {
    const user = userEvent.setup()
    const mutation = {
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue({ marked: ['e1', 'e2'], alreadyMarked: [] }),
    }
    const onClose = vi.fn()
    const onSaved = vi.fn()
    renderWithProviders(
      <FundingEditor
        mutation={mutation}
        onClose={onClose}
        onExited={vi.fn()}
        onSaved={onSaved}
        open
        selected={[
          { id: 'e1', signedAmount: -4_200 },
          { id: 'e2', signedAmount: -3_600 },
        ]}
      />,
    )

    expect(screen.getByText('2 purchases · ¥7,800')).toBeInTheDocument()
    expect(screen.getByText('Choose the date these purchases became covered.')).toBeInTheDocument()
    const submit = screen.getByRole('button', { name: 'Mark as set aside' })
    expect(submit).toBeDisabled()

    fireEvent.change(document.querySelector('input[type="date"]'), {
      target: { value: '2026-06-14' },
    })
    await user.click(submit)

    await waitFor(() => expect(mutation.mutateAsync).toHaveBeenCalledWith({
      expenseIds: ['e1', 'e2'],
      fundedOn: '2026-06-14',
    }))
    expect(onSaved).toHaveBeenCalledWith(
      { marked: ['e1', 'e2'], alreadyMarked: [] },
      '2026-06-14',
    )
    expect(onClose).toHaveBeenCalledOnce()
  })
})
