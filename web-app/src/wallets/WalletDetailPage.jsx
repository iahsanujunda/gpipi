import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  Paper,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material'
import { useNavigate, useParams } from 'react-router'
import { ArrowBackIcon, CheckIcon, EditIcon, WalletIcon } from '@/app/AppIcons'
import FundingEditor from './FundingEditor'
import WalletEditor from './WalletEditor'
import WalletTransactions from './WalletTransactions'
import {
  useUpdateWallet,
  useMarkFunding,
  useUnmarkFunding,
  useWallet,
  useWalletTransactions,
} from './queries'

function formatMoney(value) {
  const number = Number(value)
  const sign = number < 0 ? '−' : ''
  return `${sign}¥${Math.abs(number).toLocaleString('ja-JP')}`
}

function formatDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return value
  const date = new Date(`${value}T00:00:00+09:00`)
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
  }).format(date)
}

export default function WalletDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const detail = useWallet(id)
  const transactions = useWalletTransactions(id)
  const updateMutation = useUpdateWallet()
  const markMutation = useMarkFunding(id)
  const unmarkMutation = useUnmarkFunding(id)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorMounted, setEditorMounted] = useState(false)
  const [fundingOpen, setFundingOpen] = useState(false)
  const [fundingMounted, setFundingMounted] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [success, setSuccess] = useState(null)
  const [actionError, setActionError] = useState('')
  const [unmarkingId, setUnmarkingId] = useState(null)

  useEffect(() => {
    if (!success) return undefined
    const timeout = window.setTimeout(() => setSuccess(null), 6000)
    return () => window.clearTimeout(timeout)
  }, [success])

  const transactionItems = useMemo(
    () => transactions.data?.pages.flatMap((page) => page.items) ?? [],
    [transactions.data?.pages],
  )
  const eligibleIds = useMemo(() => new Set(
    detail.data?.account.kind === 'CARD'
      ? transactionItems
        .filter((item) => item.kind === 'EXPENSE' && !item.fundedOn)
        .map((item) => item.id)
      : [],
  ), [detail.data?.account.kind, transactionItems])
  const eligibleSelectedIds = useMemo(
    () => new Set([...selectedIds].filter((selectedId) => eligibleIds.has(selectedId))),
    [eligibleIds, selectedIds],
  )
  const selectedItems = transactionItems.filter((item) => eligibleSelectedIds.has(item.id))

  if (detail.isPending) {
    return (
      <Stack spacing={3} role="status" aria-label="Loading wallet">
        <Skeleton width={180} height={42} />
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Skeleton width="38%" />
          <Skeleton width="54%" height={58} />
        </Paper>
        <Skeleton width={140} height={34} />
        <WalletTransactions query={transactions} />
      </Stack>
    )
  }

  if (detail.isError) {
    return (
      <Alert severity="error" action={<Button color="inherit" onClick={() => detail.refetch()}>Retry</Button>}>
        Could not load this wallet.
      </Alert>
    )
  }

  const { account, assignedBudgets } = detail.data
  return (
    <Stack spacing={3.5}>
      <Box>
        <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/wallets')} sx={{ ml: -1 }}>
          Wallets
        </Button>
      </Box>

      {success && (
        <Alert icon={<CheckIcon />} severity="success" role="status" sx={{ border: 1, borderColor: 'brandAccent.main', bgcolor: 'highlight.main' }}>
          <Stack spacing={0.25}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>{success.message}</Typography>
            {success.detail && <Typography variant="caption">{success.detail}</Typography>}
          </Stack>
        </Alert>
      )}

      {actionError && (
        <Alert severity="error" onClose={() => setActionError('')}>{actionError}</Alert>
      )}

      <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Stack direction="row" spacing={1.5} sx={{ minWidth: 0, alignItems: 'center' }}>
          <Box sx={{ display: 'grid', placeItems: 'center', width: 46, height: 46, flex: '0 0 auto', borderRadius: 2.75, color: 'primary.main', bgcolor: 'highlight.main' }}>
            <WalletIcon />
          </Box>
          <Stack spacing={0.25} sx={{ minWidth: 0 }}>
            <Typography variant="h4" component="h1">{account.name}</Typography>
            {account.description && <Typography color="text.secondary">{account.description}</Typography>}
          </Stack>
        </Stack>
        <IconButton
          aria-label={`Edit ${account.name}`}
          onClick={() => {
            setEditorMounted(true)
            setEditorOpen(true)
          }}
          sx={{ flex: '0 0 auto', color: 'primary.main', border: 1, borderColor: 'divider', borderRadius: 2.5 }}
        >
          <EditIcon />
        </IconButton>
      </Stack>

      {account.kind === 'CARD' ? (
        <Paper
          component="section"
          aria-label="Credit-card funding summary"
          variant="outlined"
          sx={{
            p: { xs: 2.5, sm: 3 },
            borderColor: account.unfundedCount === 0 ? 'brandAccent.main' : 'divider',
            bgcolor: account.unfundedCount === 0 ? 'highlight.main' : 'background.paper',
          }}
        >
          {account.unfundedCount === 0 ? (
            <Stack spacing={2}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <CheckIcon color="primary" />
                <Stack spacing={0.25}>
                  <Typography variant="h6">All recorded purchases set aside</Typography>
                  <Typography color="text.secondary" variant="body2">Nothing needs attention</Typography>
                </Stack>
              </Stack>
              <Stack direction="row" sx={{ justifyContent: 'space-between', borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
                <Typography color="text.secondary" variant="body2">Recorded balance</Typography>
                <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {formatMoney(account.balance)}
                </Typography>
              </Stack>
            </Stack>
          ) : (
            <Stack spacing={1.5}>
              <Stack spacing={0.25}>
                <Typography color="text.secondary" sx={{ fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.08em' }}>
                  NOT YET SET ASIDE
                </Typography>
                <Typography sx={{ color: 'text.heading', fontSize: 'clamp(2rem, 7vw, 3rem)', fontWeight: 780, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.04em', textAlign: 'right' }}>
                  {formatMoney(account.unfundedAmount)}
                </Typography>
                <Typography color="text.secondary" variant="body2" sx={{ textAlign: 'right' }}>
                  {account.unfundedCount} {account.unfundedCount === 1 ? 'purchase' : 'purchases'}
                </Typography>
              </Stack>
              <Stack direction="row" sx={{ justifyContent: 'space-between', borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
                <Typography color="text.secondary" variant="body2">Recorded balance</Typography>
                <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {formatMoney(account.balance)}
                </Typography>
              </Stack>
            </Stack>
          )}
        </Paper>
      ) : (
        <Paper
          component="section"
          aria-label="Wallet balance summary"
          variant="outlined"
          sx={{ p: { xs: 2.5, sm: 3 } }}
        >
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 1.2fr) minmax(220px, .8fr)' }, gap: 3 }}>
            <Stack spacing={0.5}>
              <Typography color="text.secondary" sx={{ fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.08em' }}>
                CURRENT RECORDED BALANCE
              </Typography>
              <Typography sx={{ color: 'text.heading', fontSize: 'clamp(2rem, 7vw, 3rem)', fontWeight: 780, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.04em' }}>
                {formatMoney(account.balance)}
              </Typography>
              <Typography color="text.secondary" variant="body2">
                Incoming movements − outgoing movements − recorded expenses
              </Typography>
            </Stack>
            <Stack spacing={1}>
              <Typography color="text.secondary" sx={{ fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.08em' }}>
                ASSIGNED BUDGETS
              </Typography>
              {assignedBudgets.length > 0 ? (
                <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
                  {assignedBudgets.map((budget) => (
                    <Chip key={budget.id} label={`${budget.name} · ${budget.period}`} variant="outlined" />
                  ))}
                </Stack>
              ) : (
                <Typography color="text.secondary" variant="body2">No active budget lines use this wallet.</Typography>
              )}
            </Stack>
          </Box>
        </Paper>
      )}

      {account.kind === 'CARD' && (
        <Stack component="section" spacing={1}>
          <Typography color="text.secondary" sx={{ fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.08em' }}>
            ASSIGNED {assignedBudgets.length === 1 ? 'BUDGET' : 'BUDGETS'}
          </Typography>
          {assignedBudgets.length > 0 ? (
            <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
              {assignedBudgets.map((budget) => (
                <Chip key={budget.id} label={budget.name} variant="outlined" />
              ))}
            </Stack>
          ) : (
            <Typography color="text.secondary" variant="body2">No active budget lines use this wallet.</Typography>
          )}
        </Stack>
      )}

      <Stack component="section" aria-labelledby="wallet-transactions-heading" spacing={1.5}>
        <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between', gap: 2 }}>
          <Typography id="wallet-transactions-heading" variant="h5" component="h2">Transactions</Typography>
          <Typography color="text.secondary" variant="body2">Newest first</Typography>
        </Stack>
        <WalletTransactions
          query={transactions}
          walletKind={account.kind}
          selectedIds={eligibleSelectedIds}
          unmarkingId={unmarkingId}
          onToggleSelect={(item) => {
            setActionError('')
            setSelectedIds((current) => {
              const next = new Set([...current].filter((selectedId) => eligibleIds.has(selectedId)))
              if (next.has(item.id)) next.delete(item.id)
              else if (next.size < 100) next.add(item.id)
              return next
            })
          }}
          onUnmark={async (item) => {
            setActionError('')
            setUnmarkingId(item.id)
            try {
              await unmarkMutation.mutateAsync(item.id)
            } catch (error) {
              setActionError(error.message || 'The set-aside mark could not be removed.')
            } finally {
              setUnmarkingId(null)
            }
          }}
        />
      </Stack>

      {selectedItems.length >= 100 && (
        <Alert severity="info" role="status">Selection limit reached. Deselect a purchase to choose another.</Alert>
      )}

      {account.kind === 'CARD' && selectedItems.length > 0 && (
        <Paper
          role="region"
          aria-label="Selected purchases"
          variant="outlined"
          sx={(pageTheme) => ({
            position: 'fixed',
            zIndex: pageTheme.zIndex.appBar,
            left: { xs: 16, sm: '50%' },
            right: { xs: 16, sm: 'auto' },
            bottom: 'calc(88px + env(safe-area-inset-bottom))',
            width: { sm: 'min(560px, calc(100vw - 32px))' },
            transform: { sm: 'translateX(-50%)' },
            p: 1.5,
            borderColor: 'brandAccent.main',
            boxShadow: '0 5px 14px rgba(29, 78, 137, 0.22)',
          })}
        >
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {selectedItems.length} selected · {formatMoney(
                selectedItems.reduce((total, item) => total + Math.abs(Number(item.signedAmount)), 0),
              )}
            </Typography>
            <Button
              variant="contained"
              onClick={() => {
                setFundingMounted(true)
                setFundingOpen(true)
              }}
            >
              Set aside
            </Button>
          </Stack>
        </Paper>
      )}

      {editorMounted && (
        <WalletEditor
          wallet={account}
          mutation={updateMutation}
          onClose={() => setEditorOpen(false)}
          onExited={() => setEditorMounted(false)}
          onSaved={(name, request) => {
            if (request.kind !== 'CARD') setSelectedIds(new Set())
            setSuccess({ message: `${name} saved` })
          }}
          open={editorOpen}
        />
      )}

      {fundingMounted && (
        <FundingEditor
          mutation={markMutation}
          onClose={() => setFundingOpen(false)}
          onExited={() => setFundingMounted(false)}
          onSaved={(result, fundedOn) => {
            const resolved = new Set([
              ...result.marked,
              ...result.alreadyMarked.map((item) => item.expenseId),
            ])
            setSelectedIds((current) => new Set([...current].filter((itemId) => !resolved.has(itemId))))
            const markedCount = result.marked.length
            const alreadyCount = result.alreadyMarked.length
            setSuccess({
              message: alreadyCount === 0
                ? `${markedCount} ${markedCount === 1 ? 'purchase' : 'purchases'} marked set aside`
                : `${markedCount} newly marked · ${alreadyCount} already set aside`,
              detail: alreadyCount === 0 ? formatDateKey(fundedOn) : undefined,
            })
          }}
          open={fundingOpen}
          selected={selectedItems}
        />
      )}
    </Stack>
  )
}
