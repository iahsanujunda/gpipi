import { useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogContent,
  IconButton,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { CloseIcon } from '@/app/AppIcons'
import AdaptiveDateField from '@/components/AdaptiveDateField'
import AnimatedBottomSheet from '@/components/AnimatedBottomSheet'

const HOUSEHOLD_ZONE = 'Asia/Tokyo'

function householdToday() {
  const parts = new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: '2-digit',
    timeZone: HOUSEHOLD_ZONE,
    year: 'numeric',
  }).formatToParts(new Date())
  const part = (type) => parts.find((candidate) => candidate.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

function formatMoney(value) {
  return `¥${Number(value).toLocaleString('ja-JP')}`
}

function FundingSurface({ mutation, onClose, onSaved, selected }) {
  const [today] = useState(() => householdToday())
  const [fundedOn, setFundedOn] = useState('')
  const [serverError, setServerError] = useState('')
  const amount = selected.reduce((total, item) => total + Math.abs(Number(item.signedAmount)), 0)
  const purchaseLabel = `${selected.length} ${selected.length === 1 ? 'purchase' : 'purchases'}`
  const dateError = !fundedOn
    ? 'Choose the date these purchases became covered.'
    : fundedOn > today ? 'Future set-aside dates are not allowed.' : ''

  async function submit() {
    if (dateError) return
    setServerError('')
    try {
      const result = await mutation.mutateAsync({
        expenseIds: selected.map((item) => item.id),
        fundedOn,
      })
      onSaved(result, fundedOn)
      onClose()
    } catch (error) {
      setServerError(error.message || 'The purchases could not be marked. Try again.')
    }
  }

  return (
    <Stack sx={{ flex: '1 1 auto', width: '100%', maxHeight: 'inherit', minHeight: 0, overflow: 'hidden' }}>
      <Stack direction="row" sx={{ flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', px: 3, pt: 3, pb: 1.5 }}>
        <Typography variant="h6">Set aside {purchaseLabel}</Typography>
        <IconButton aria-label="Close set-aside form" onClick={onClose} disabled={mutation.isPending}>
          <CloseIcon />
        </IconButton>
      </Stack>

      <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 3, pb: 3 }}>
        <Stack spacing={2}>
          <Typography color="text.secondary" variant="body2">
            {purchaseLabel} · {formatMoney(amount)}
          </Typography>
          {serverError && <Alert severity="error">{serverError}</Alert>}
          <AdaptiveDateField
            required
            autoFocus
            label="Date money was set aside"
            name="fundedOn"
            value={fundedOn}
            max={today}
            error={Boolean(dateError)}
            helperText={dateError}
            onChange={(event) => {
              setFundedOn(event.target.value)
              setServerError('')
            }}
            fullWidth
          />
        </Stack>
      </Box>

      <Stack spacing={1} sx={{ flexShrink: 0, px: 3, pt: 1.5, pb: 'max(20px, env(safe-area-inset-bottom))', borderTop: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Button
          variant="contained"
          onClick={submit}
          disabled={Boolean(dateError)}
          loading={mutation.isPending}
        >
          Mark as set aside
        </Button>
        <Button onClick={onClose} disabled={mutation.isPending}>Cancel</Button>
      </Stack>
    </Stack>
  )
}

export default function FundingEditor({ mutation, onClose, onExited, onSaved, open, selected }) {
  const theme = useTheme()
  const mobile = useMediaQuery(theme.breakpoints.down('md'))
  const purchaseLabel = `${selected.length} ${selected.length === 1 ? 'purchase' : 'purchases'}`
  const surface = (
    <FundingSurface
      mutation={mutation}
      onClose={onClose}
      onSaved={onSaved}
      selected={selected}
    />
  )

  if (mobile) {
    return (
      <AnimatedBottomSheet
        open={open}
        onClose={onClose}
        disableDismiss={mutation.isPending}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': `Set aside ${purchaseLabel}`,
            sx: { '--bottom-sheet-feature-max-height': 'min(520px, 80dvh)' },
          },
          transition: { onExited },
        }}
      >
        {surface}
      </AnimatedBottomSheet>
    )
  }

  return (
    <Dialog
      open={open}
      onClose={mutation.isPending ? undefined : onClose}
      fullWidth
      maxWidth="sm"
      slotProps={{
        paper: { 'aria-label': `Set aside ${purchaseLabel}`, sx: { overflow: 'hidden' } },
        backdrop: { sx: { bgcolor: 'scrim.main' } },
        transition: { onExited },
      }}
    >
      <DialogContent sx={{ display: 'flex', p: '0 !important', overflow: 'hidden' }}>
        {surface}
      </DialogContent>
    </Dialog>
  )
}
