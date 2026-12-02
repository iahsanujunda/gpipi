import { useState } from 'react'
import {
  Alert,
  Button,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import { Link, useLocation, useNavigate } from 'react-router'
import { ArrowBackIcon, SheetIcon } from '@/app/AppIcons'
import { useCreateProgramFromSheet } from './queries'

const eyebrowSx = {
  color: 'text.secondary',
  fontSize: '0.6875rem',
  fontWeight: 750,
  letterSpacing: '0.09em',
  textTransform: 'uppercase',
}

function weekRange(weekNumbers) {
  if (!weekNumbers?.length) return null
  const first = Math.min(...weekNumbers)
  const last = Math.max(...weekNumbers)
  return first === last ? `Week ${first}` : `Weeks ${first}–${last}`
}

function tabState(preview) {
  return (preview?.tabs ?? []).map((tab) => ({
    googleSheetId: tab.googleSheetId,
    title: tab.title,
    hasWeeks: tab.hasWeeks,
    carriedOver: tab.carriedOver,
    include: tab.proposedInclude,
    workoutName: tab.proposedWorkoutName,
  }))
}

/**
 * Phase 5 §4.2, mockup screen 05: name the program and decide every tab once. The preview comes
 * from the Sheet picker through router state; nothing exists server-side until Create.
 */
export default function TrainingNewProgramPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const create = useCreateProgramFromSheet()
  const selectionToken = location.state?.selectionToken
  const preview = location.state?.preview
  const [name, setName] = useState(preview?.proposedName ?? '')
  const [tabs, setTabs] = useState(() => tabState(preview))
  const [error, setError] = useState(null)

  if (!preview || !selectionToken) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 620, alignItems: 'flex-start' }}>
        <Typography component="h1" variant="h4">New program</Typography>
        <Alert severity="info">Choose the Sheet again to start a new program.</Alert>
        <Button component={Link} to="/training?newProgram=1" variant="contained">Choose a Sheet</Button>
      </Stack>
    )
  }

  const included = tabs.filter((tab) => tab.include)
  const carried = tabs.some((tab) => tab.carriedOver)
  const ready = name.trim() && included.length > 0 && included.every((tab) => tab.workoutName.trim())
  const weeks = weekRange(preview.weekNumbers)

  function update(index, changes) {
    setTabs((current) => current.map((tab, tabIndex) => tabIndex === index ? { ...tab, ...changes } : tab))
  }

  async function submit(event) {
    event.preventDefault()
    setError(null)
    try {
      await create.mutateAsync({
        selectionToken,
        name: name.trim(),
        tabs: tabs.map((tab) => ({
          googleSheetId: tab.googleSheetId,
          include: tab.include,
          workoutName: tab.include ? tab.workoutName.trim() : null,
        })),
      })
      navigate('/training', { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <Stack component="form" onSubmit={submit} spacing={3} sx={{ maxWidth: 760 }}>
      <Button component={Link} startIcon={<ArrowBackIcon />} sx={{ alignSelf: 'flex-start' }} to="/training">
        Training
      </Button>

      <Stack spacing={0.75}>
        <Typography component="h1" variant="h4">New program</Typography>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'text.secondary' }}>
          <SheetIcon aria-hidden="true" sx={{ color: 'primary.main', fontSize: 20 }} />
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
            {[preview.spreadsheetTitle, `${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'}`, weeks].filter(Boolean).join(' · ')}
          </Typography>
        </Stack>
      </Stack>

      {error && (
        <Alert
          action={<Button color="inherit" component={Link} size="small" to="/training?newProgram=1">Choose again</Button>}
          severity="error"
        >
          {error}
        </Alert>
      )}

      <TextField
        helperText="From the file title"
        label="Program name"
        onChange={(event) => setName(event.target.value)}
        required
        value={name}
      />

      <Stack component="section" aria-labelledby="workout-tabs-label" spacing={1.25}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Typography id="workout-tabs-label" sx={eyebrowSx}>Workout tabs</Typography>
          {carried && <Typography color="text.secondary" variant="caption">Same mapping as your current program</Typography>}
        </Stack>
        {tabs.map((tab, index) => (
          <Paper
            key={tab.googleSheetId}
            variant="outlined"
            sx={{ p: { xs: 1.75, sm: 2 }, bgcolor: tab.include ? 'background.paper' : 'background.default' }}
          >
            <Stack spacing={1.5}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Stack sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{tab.title}</Typography>
                  <Typography color="text.secondary" variant="body2">
                    {tab.include ? 'Workout' : tab.hasWeeks ? 'Not a workout' : 'No week labels · not a workout'}
                  </Typography>
                </Stack>
                <Switch
                  checked={tab.include}
                  onChange={(event) => update(index, { include: event.target.checked })}
                  slotProps={{ input: { 'aria-label': `Include ${tab.title} as a workout` } }}
                />
              </Stack>
              {tab.include && (
                <TextField
                  label={`Workout name for ${tab.title}`}
                  onChange={(event) => update(index, { workoutName: event.target.value })}
                  required
                  size="small"
                  value={tab.workoutName}
                />
              )}
            </Stack>
          </Paper>
        ))}
      </Stack>

      <Paper variant="outlined" sx={{ p: 2, bgcolor: 'highlight.main', borderColor: 'brandAccent.main' }}>
        <Typography sx={{ fontWeight: 700 }}>Becomes the active program</Typography>
        <Typography color="text.secondary" variant="body2">
          Your current program stays in history with all its logged workouts.
        </Typography>
      </Paper>

      <Button disabled={!ready || create.isPending} size="large" type="submit" variant="contained">
        {create.isPending ? 'Creating…' : 'Create program'}
      </Button>
    </Stack>
  )
}
