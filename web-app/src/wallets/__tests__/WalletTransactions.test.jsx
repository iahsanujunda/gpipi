import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WalletTransactions from '@/wallets/WalletTransactions'
import { renderWithProviders } from '@/test/renderWithProviders'

const unfunded = {
  kind: 'EXPENSE',
  id: 'expense-open',
  occurredAt: '2026-06-18T03:00:00+09:00',
  signedAmount: -4_500,
  merchant: 'Rental car',
  description: 'Rental car',
  categoryName: 'Card spending',
  fundedOn: null,
}

const funded = {
  kind: 'EXPENSE',
  id: 'expense-funded',
  occurredAt: '2026-06-12T03:00:00+09:00',
  signedAmount: -4_200,
  merchant: 'OpenRouter',
  description: 'OpenRouter',
  categoryName: 'Card spending',
  fundedOn: '2026-06-14',
}

const movement = {
  kind: 'MONEY_MOVEMENT',
  id: 'movement-1',
  occurredAt: '2026-06-14T00:00:00+09:00',
  signedAmount: 30_000,
  direction: 'INCOMING',
  counterpartyName: 'Travel wallet',
}

function query(items = [unfunded, funded, movement]) {
  return {
    data: { pages: [{ items }] },
    hasNextPage: false,
    isError: false,
    isPending: false,
  }
}

describe('WalletTransactions credit-card funding controls', () => {
  it('selects only unfunded expenses and removes a dated mark directly', async () => {
    const user = userEvent.setup()
    const onToggleSelect = vi.fn()
    const onUnmark = vi.fn()
    renderWithProviders(
      <WalletTransactions
        query={query()}
        walletKind="CARD"
        selectedIds={new Set()}
        onToggleSelect={onToggleSelect}
        onUnmark={onUnmark}
      />,
    )

    const checkbox = screen.getByRole('checkbox', { name: 'Select Rental car' })
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.getByText('Set aside on 14 Jun 2026')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /OpenRouter/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Travel wallet/ })).not.toBeInTheDocument()

    await user.click(checkbox)
    await user.click(screen.getByRole('button', { name: 'Remove mark' }))

    expect(onToggleSelect).toHaveBeenCalledWith(unfunded)
    expect(onUnmark).toHaveBeenCalledWith(funded)
  })

  it('keeps selected rows enabled and disables new rows at the 100 item limit', () => {
    const selectedIds = new Set(Array.from({ length: 100 }, (_, index) => `selected-${index}`))
    const selected = { ...unfunded, id: 'selected-0' }
    const available = { ...unfunded, id: 'available', merchant: 'Supabase', description: 'Supabase' }

    renderWithProviders(
      <WalletTransactions
        query={query([selected, available])}
        walletKind="CARD"
        selectedIds={selectedIds}
      />,
    )

    expect(screen.getByRole('checkbox', { name: 'Select Rental car' })).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: 'Select Supabase' })).toBeDisabled()
  })

  it('leaves cash-wallet transactions unchanged', () => {
    renderWithProviders(<WalletTransactions query={query()} walletKind="CASH" />)

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByText('Set aside on 14 Jun 2026')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove mark' })).not.toBeInTheDocument()
  })
})
