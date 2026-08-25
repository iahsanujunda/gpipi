import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import WalletDetailPage from '@/wallets/WalletDetailPage'
import { renderWithProviders } from '@/test/renderWithProviders'

const mockState = vi.hoisted(() => ({
  detail: null,
  markMutation: { isPending: false, mutateAsync: vi.fn() },
  transactions: null,
  unmarkMutation: { isPending: false, mutateAsync: vi.fn() },
  updateMutation: { isPending: false, mutateAsync: vi.fn() },
}))

vi.mock('@/wallets/queries', () => ({
  useMarkFunding: () => mockState.markMutation,
  useUnmarkFunding: () => mockState.unmarkMutation,
  useUpdateWallet: () => mockState.updateMutation,
  useWallet: () => mockState.detail,
  useWalletTransactions: () => mockState.transactions,
}))

function expense(id, merchant, amount, fundedOn = null) {
  return {
    kind: 'EXPENSE',
    id,
    occurredAt: '2026-06-14T03:00:00+09:00',
    signedAmount: -amount,
    merchant,
    description: merchant,
    categoryName: 'Card spending',
    fundedOn,
  }
}

function renderPage() {
  return renderWithProviders(
    <Routes>
      <Route path="/wallets/:id" element={<WalletDetailPage />} />
    </Routes>,
    { route: '/wallets/card-1' },
  )
}

describe('WalletDetailPage card funding flow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockState.markMutation.mutateAsync.mockResolvedValue({ marked: ['e1', 'e2'], alreadyMarked: [] })
    mockState.unmarkMutation.mutateAsync.mockResolvedValue(null)
    mockState.detail = {
      data: {
        account: {
          id: 'card-1',
          name: 'JCB card',
          description: null,
          balance: -12_300,
          assignedBudgetCount: 1,
          kind: 'CARD',
          unfundedAmount: 12_300,
          unfundedCount: 3,
        },
        assignedBudgets: [{ id: 'budget-1', name: 'Card spending', period: 'MONTHLY' }],
      },
      isError: false,
      isPending: false,
    }
    mockState.transactions = {
      data: { pages: [{ items: [
        expense('e1', 'OpenRouter', 4_200),
        expense('e2', 'Supabase', 3_600),
        expense('e3', 'Anthropic', 4_500, '2026-06-12'),
      ] }] },
      hasNextPage: false,
      isError: false,
      isPending: false,
    }
  })

  it('selects purchases, marks them with a required date, and announces success', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole('checkbox', { name: 'Select OpenRouter' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Supabase' }))
    expect(screen.getByText('2 selected · ¥7,800')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Set aside' }))
    fireEvent.change(document.querySelector('input[type="date"]'), {
      target: { value: '2026-06-14' },
    })
    await user.click(screen.getByRole('button', { name: 'Mark as set aside' }))

    const success = await screen.findByRole('status')
    expect(within(success).getByText('2 purchases marked set aside')).toBeInTheDocument()
    expect(within(success).getByText('14 Jun 2026')).toBeInTheDocument()
    await waitFor(() => expect(mockState.markMutation.mutateAsync).toHaveBeenCalledWith({
      expenseIds: ['e1', 'e2'],
      fundedOn: '2026-06-14',
    }))
    expect(screen.queryByText('2 selected · ¥7,800')).not.toBeInTheDocument()
  })

  it('renders the all-covered state and removes a mark without confirmation', async () => {
    const user = userEvent.setup()
    mockState.detail.data.account = {
      ...mockState.detail.data.account,
      balance: -4_500,
      unfundedAmount: 0,
      unfundedCount: 0,
    }
    mockState.transactions.data.pages[0].items = [expense('e3', 'Anthropic', 4_500, '2026-06-12')]
    renderPage()

    expect(screen.getByText('All recorded purchases set aside')).toBeInTheDocument()
    expect(screen.getByText('Nothing needs attention')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove mark' }))

    await waitFor(() => expect(mockState.unmarkMutation.mutateAsync).toHaveBeenCalledWith('e3'))
    expect(screen.queryByText(/confirm/i)).not.toBeInTheDocument()
  })
})
