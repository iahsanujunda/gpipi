import { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Paper,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { SheetIcon } from '@/app/AppIcons'
import { useGoogleSheets } from './queries'

export function GoogleConnection({ status, onConnect, onDisconnect, pending }) {
  if (!status.configured) {
    return (
      <Alert severity="warning">
        Google import is not configured on the server. Missing: {(status.missingConfiguration ?? []).join(', ') || 'unknown settings'}.
      </Alert>
    )
  }
  return status.connected ? (
    <Button color="inherit" disabled={pending} onClick={onDisconnect} variant="text">
      Disconnect Google
    </Button>
  ) : (
    <Button disabled={pending} onClick={onConnect} variant="contained" size="large">
      {status.requiresReconnect ? 'Reconnect Google' : 'Connect Google'}
    </Button>
  )
}

export function GoogleSheetSelector({ onChoose, onDisconnect, pending }) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    const timeout = window.setTimeout(() => setQuery(search.trim()), 300)
    return () => window.clearTimeout(timeout)
  }, [search])

  const sheetsQuery = useGoogleSheets(query)
  const sheets = sheetsQuery.data?.pages.flatMap((page) => page.sheets) ?? []

  return (
    <Stack aria-label="Google Sheets" component="section" spacing={2}>
      <TextField
        label="Search Sheets"
        onChange={(event) => setSearch(event.target.value)}
        value={search}
      />

      {sheetsQuery.isPending && (
        <Stack aria-label="Loading Google Sheets" role="status" spacing={1}>
          {[1, 2, 3].map((row) => <Skeleton key={row} height={68} variant="rounded" />)}
        </Stack>
      )}

      {sheetsQuery.isError && (
        <Alert
          action={<Button color="inherit" onClick={() => sheetsQuery.refetch()} size="small">Retry</Button>}
          severity="error"
        >
          {sheetsQuery.error.message}
        </Alert>
      )}

      {!sheetsQuery.isPending && !sheetsQuery.isError && sheets.length === 0 && (
        <Typography color="text.secondary">
          {query ? `No Google Sheets match “${query}”.` : 'No Google Sheets found.'}
        </Typography>
      )}

      {sheets.length > 0 && (
        <Stack spacing={1}>
          <Typography color="text.secondary" sx={{ letterSpacing: '0.08em' }} variant="caption">
            RECENTLY MODIFIED
          </Typography>
          {sheets.map((sheet) => (
            <Paper key={sheet.selectionToken} variant="outlined" sx={{ p: 1.5 }}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <SheetIcon color="primary" />
                <Stack sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap>{sheet.name}</Typography>
                  <Typography color="text.secondary" variant="caption">
                    Modified {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(sheet.modifiedAt))}
                  </Typography>
                </Stack>
                <Button
                  aria-label={`Choose ${sheet.name}`}
                  disabled={pending}
                  onClick={() => onChoose(sheet.selectionToken)}
                  sx={{ '&:active': { transform: 'scale(0.97)' } }}
                  variant="outlined"
                >
                  Choose
                </Button>
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}

      {sheetsQuery.hasNextPage && (
        <Button
          disabled={sheetsQuery.isFetchingNextPage}
          onClick={() => sheetsQuery.fetchNextPage()}
          variant="outlined"
        >
          {sheetsQuery.isFetchingNextPage ? 'Loading Sheets…' : 'Load more Sheets'}
        </Button>
      )}
      <Typography color="text.secondary" variant="caption">Google Sheets only · sorted by recently modified</Typography>
      <Button color="inherit" disabled={pending} onClick={onDisconnect} sx={{ alignSelf: 'flex-start' }} variant="text">
        Disconnect Google
      </Button>
    </Stack>
  )
}
