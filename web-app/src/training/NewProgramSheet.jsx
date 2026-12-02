import { useId, useState } from 'react'
import { Alert, Box, Button, IconButton, Skeleton, Stack, Typography } from '@mui/material'
import { useNavigate } from 'react-router'
import AnimatedBottomSheet from '@/components/AnimatedBottomSheet'
import { CloseIcon } from '@/app/AppIcons'
import { GoogleConnection, GoogleSheetSelector } from './GoogleSheetSelector'
import {
  useConnectGoogle,
  useDisconnectGoogle,
  useGoogleTrainingStatus,
  usePreviewProgramFromSheet,
} from './queries'

function NewProgramContent({ titleId, onClose }) {
  const navigate = useNavigate()
  const status = useGoogleTrainingStatus()
  const connect = useConnectGoogle('/training')
  const disconnect = useDisconnectGoogle()
  const preview = usePreviewProgramFromSheet()
  const [error, setError] = useState(null)
  const connected = status.data?.connected

  async function connectGoogle() {
    setError(null)
    try {
      const result = await connect.mutateAsync()
      window.location.assign(result.authorizationUrl)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function chooseSheet(selectionToken) {
    setError(null)
    try {
      const result = await preview.mutateAsync(selectionToken)
      onClose()
      navigate('/training/program/from-sheet', { state: { selectionToken, preview: result } })
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  function createWithoutSheet() {
    onClose()
    navigate('/training/program')
  }

  return (
    <Stack sx={{ minHeight: 0, width: '100%', maxWidth: 600, mx: 'auto' }}>
      <Stack
        direction="row"
        spacing={2}
        sx={{ alignItems: 'flex-start', justifyContent: 'space-between', flexShrink: 0, px: { xs: 2.5, sm: 4 }, pt: 4, pb: 2 }}
      >
        <Stack spacing={0.5}>
          <Typography id={titleId} component="h2" variant="h5">New program</Typography>
          <Typography color="text.secondary" variant="body2">
            {connected ? 'Pick this month’s Sheet from your trainer.' : 'Connect Google once to list your trainer’s Sheets.'}
          </Typography>
        </Stack>
        <IconButton aria-label="Close new program" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Stack>

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          px: { xs: 2.5, sm: 4 },
          pb: 'calc(28px + env(safe-area-inset-bottom))',
        }}
      >
        <Stack spacing={2.25}>
          {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
          {preview.isPending && <Alert role="status" severity="info">Reading the Sheet’s tabs and weeks…</Alert>}
          {status.isPending && <Skeleton aria-label="Checking Google connection" height={56} variant="rounded" />}
          {status.isError && <Alert severity="error">{status.error.message}</Alert>}
          {status.data && !connected && (
            <GoogleConnection
              onConnect={connectGoogle}
              onDisconnect={() => {}}
              pending={connect.isPending}
              status={status.data}
            />
          )}
          {connected && (
            <GoogleSheetSelector
              onChoose={chooseSheet}
              onDisconnect={async () => {
                await disconnect.mutateAsync()
                status.refetch()
              }}
              pending={preview.isPending || disconnect.isPending}
            />
          )}
          <Button onClick={createWithoutSheet} sx={{ alignSelf: 'flex-start' }} variant="text">
            Create without a Sheet
          </Button>
        </Stack>
      </Box>
    </Stack>
  )
}

/** Main-button "New program": choose this month's trainer Sheet, or create a program by hand. */
export default function NewProgramSheet({ open, onClose }) {
  const titleId = useId()
  return (
    <AnimatedBottomSheet
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          'aria-labelledby': titleId,
          sx: {
            '--bottom-sheet-feature-max-height': 'calc(100dvh - 48px)',
            display: 'flex',
            flexDirection: 'column',
          },
        },
      }}
    >
      <NewProgramContent onClose={onClose} titleId={titleId} />
    </AnimatedBottomSheet>
  )
}
