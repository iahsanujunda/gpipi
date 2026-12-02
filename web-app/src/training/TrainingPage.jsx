import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  IconButton,
  Paper,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { AddIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, MoreIcon, SheetIcon } from '@/app/AppIcons'
import { usePageAction } from '@/app/pageActions'
import AnimatedBottomSheet from '@/components/AnimatedBottomSheet'
import NewProgramSheet from './NewProgramSheet'
import ProgramSheet from './ProgramSheet'
import { usePullTrainingWeek, useTrainingLifecycle, useTrainingOverview } from './queries'

const statusLabels = {
  COMPLETED: 'Completed',
  IN_PROGRESS: 'In progress',
  NOT_STARTED: 'Not started',
  SKIPPED: 'Skipped',
}

function formatDate(value) {
  if (!value) return null
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`))
}

const eyebrowSx = {
  color: 'text.secondary',
  fontSize: '0.6875rem',
  fontWeight: 750,
  letterSpacing: '0.09em',
  textTransform: 'uppercase',
}

function pulledLabel(value) {
  if (!value) return null
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000)
  if (days <= 0) return 'Pulled from the Sheet today'
  if (days === 1) return 'Pulled from the Sheet yesterday'
  return `Pulled from the Sheet ${days} days ago`
}

/** Phase 5 §4.3: every authored week with its state, plus Sheet weeks not pulled yet (dashed). */
function WeekStrip({ data, onSelect }) {
  const authored = new Set(data.authoredWeekNumbers)
  const weeks = [...new Set([...data.authoredWeekNumbers, ...data.sheetWeekNumbers])].sort((left, right) => left - right)
  const resolved = new Set(data.resolvedWeekNumbers)

  return (
    <Box
      component="nav"
      aria-label="Weeks"
      sx={{ display: 'flex', gap: 1, overflowX: 'auto', pb: 0.5, mx: { xs: -2, sm: 0 }, px: { xs: 2, sm: 0 }, scrollbarWidth: 'none' }}
    >
      {weeks.map((week) => {
        const selected = week === data.selectedWeekNumber
        const pulled = authored.has(week)
        const label = resolved.has(week)
          ? 'Done'
          : week === data.currentWeekNumber && pulled ? 'Current' : pulled ? 'Ready' : 'In Sheet'
        return (
          <ButtonBase
            key={week}
            aria-current={selected ? 'page' : undefined}
            aria-label={`Week ${week}, ${label}`}
            onClick={() => onSelect(week)}
            sx={{
              flex: '0 0 auto',
              minWidth: 84,
              minHeight: 56,
              px: 1.5,
              borderRadius: 2,
              border: 1,
              borderStyle: pulled ? 'solid' : 'dashed',
              borderColor: selected ? 'primary.main' : 'divider',
              bgcolor: selected ? 'primary.main' : pulled ? 'background.paper' : 'background.default',
              color: selected ? 'primary.contrastText' : pulled ? 'text.heading' : 'text.secondary',
              flexDirection: 'column',
              gap: 0.25,
            }}
          >
            <Typography sx={{ fontWeight: 700, fontSize: '0.875rem', color: 'inherit' }}>Week {week}</Typography>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
              {label === 'Done' && <CheckIcon aria-hidden="true" sx={{ fontSize: 14, color: selected ? 'inherit' : 'brandAccent.main' }} />}
              <Typography sx={{ ...eyebrowSx, fontSize: '0.625rem', color: 'inherit', opacity: selected ? 0.9 : 1 }}>{label}</Typography>
            </Stack>
          </ButtonBase>
        )
      })}
    </Box>
  )
}

function UnpulledWeek({ weekNumber, onPull, pending, addWorkoutTo }) {
  return (
    <Stack spacing={1.5}>
      <Paper variant="outlined" sx={{ p: { xs: 2.25, sm: 3 } }}>
        <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Box sx={{ width: 44, height: 44, borderRadius: '50%', bgcolor: 'highlight.main', color: 'primary.main', display: 'grid', placeItems: 'center' }}>
            <SheetIcon aria-hidden="true" />
          </Box>
          <Typography component="h2" variant="h6">Week {weekNumber} isn’t in the app yet</Typography>
          <Typography color="text.secondary" variant="body2">
            Pull it when you’re about to train. Later weeks may still change in the Sheet.
          </Typography>
          <Button disabled={pending} fullWidth onClick={onPull} size="large" variant="contained">
            Pull Week {weekNumber} from Sheet
          </Button>
        </Stack>
      </Paper>
      {addWorkoutTo && (
        <Button component={Link} startIcon={<AddIcon />} to={addWorkoutTo} variant="outlined">
          Add your own workout
        </Button>
      )}
    </Stack>
  )
}

function WorkoutCard({ selectedWeek, workout, onLifecycle, lifecyclePending, onPullLatest, pullPending }) {
  const action = workout.status === 'COMPLETED'
    ? 'Review'
    : workout.status === 'IN_PROGRESS' ? 'Continue' : 'Open'
  const canPull = Boolean(onPullLatest) && workout.status === 'NOT_STARTED' && workout.sheetTabId != null
  const detail = workout.status === 'NOT_STARTED'
    ? (canPull && pulledLabel(workout.pulledAt)) || 'Prescription ready to review'
    : workout.status === 'SKIPPED'
      ? 'Kept in history'
      : [
          workout.performedOn ? `Performed ${formatDate(workout.performedOn)}` : null,
          `${workout.setCount} ${workout.setCount === 1 ? 'set' : 'sets'} logged`,
        ].filter(Boolean).join(' · ')

  return (
    <Paper component="article" variant="outlined" sx={{ p: { xs: 2.25, sm: 2.5 }, minWidth: 0 }}>
      <Stack spacing={1.75}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Stack spacing={0.75} sx={{ flexGrow: 1, minWidth: 0 }}>
            <Chip
              label={statusLabels[workout.status] ?? workout.status}
              size="small"
              sx={{ alignSelf: 'flex-start', textTransform: 'uppercase' }}
            />
            <Typography component="h3" variant="h6">{workout.workoutName}</Typography>
            <Typography color="text.secondary" variant="body2">{detail}</Typography>
          </Stack>
          <Button
            component={Link}
            to={`/training/weeks/${selectedWeek}/workouts/${workout.workoutId}`}
            variant={workout.status === 'IN_PROGRESS' ? 'contained' : 'outlined'}
            sx={{ flexShrink: 0 }}
          >
            {action}
          </Button>
        </Stack>
        {canPull && (
          <Button
            disabled={pullPending}
            onClick={() => onPullLatest(workout)}
            startIcon={<SheetIcon />}
            sx={{ alignSelf: 'flex-start' }}
            variant="outlined"
          >
            Pull latest
          </Button>
        )}
        {workout.status === 'NOT_STARTED' && (
          <Button
            disabled={lifecyclePending}
            onClick={() => onLifecycle('skip', workout)}
            size="small"
            sx={{ alignSelf: 'flex-start' }}
          >
            Skip this workout week
          </Button>
        )}
        {workout.status === 'SKIPPED' && (
          <Button
            disabled={lifecyclePending}
            onClick={() => onLifecycle('restore', workout)}
            size="small"
            sx={{ alignSelf: 'flex-start' }}
          >
            Restore this workout week
          </Button>
        )}
      </Stack>
    </Paper>
  )
}

function TrainingLoading() {
  return (
    <Stack aria-label="Loading training" role="status" spacing={2}>
      <Skeleton width={180} height={46} />
      <Skeleton variant="rounded" height={72} />
      <Skeleton variant="rounded" height={150} />
      <Skeleton variant="rounded" height={150} />
    </Stack>
  )
}

function NoActiveProgram({ onNewProgram }) {
  return (
    <Stack spacing={2.5} sx={{ maxWidth: 620, alignItems: 'flex-start' }}>
      <Typography component="h1" variant="h4">No Active Program</Typography>
      <Typography color="text.secondary">Start a program from your trainer’s Sheet, or create one by hand.</Typography>
      <Button onClick={onNewProgram} startIcon={<AddIcon />} variant="contained">
        New program
      </Button>
    </Stack>
  )
}

export default function TrainingPage() {
  const { weekNumber: routeWeek } = useParams()
  const requestedWeek = routeWeek ? Number.parseInt(routeWeek, 10) : undefined
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const overview = useTrainingOverview(Number.isInteger(requestedWeek) ? requestedWeek : undefined)
  const skip = useTrainingLifecycle('skip')
  const restore = useTrainingLifecycle('restore')
  const pull = usePullTrainingWeek()
  const [pulling, setPulling] = useState(null)
  const [notice, setNotice] = useState(null)
  const [addWorkoutOpen, setAddWorkoutOpen] = useState(false)
  const [programSheetOpen, setProgramSheetOpen] = useState(false)
  const [newProgramOpen, setNewProgramOpen] = useState(false)
  const openNewProgram = useCallback(() => setNewProgramOpen(true), [])

  usePageAction(useMemo(() => ({
    id: 'add-training-program',
    label: 'New program',
    icon: AddIcon,
    onSelect: openNewProgram,
  }), [openNewProgram]))

  // Returning from Google consent (or "Choose the Sheet again") opens the New program sheet.
  const newProgramFromUrl = searchParams.get('newProgram') === '1' || searchParams.get('google') === 'connected'
  const newProgramSheetOpen = newProgramOpen || newProgramFromUrl
  function closeNewProgram() {
    setNewProgramOpen(false)
    if (newProgramFromUrl) {
      setSearchParams((params) => {
        params.delete('newProgram')
        params.delete('google')
        return params
      }, { replace: true })
    }
  }

  useEffect(() => {
    if (!routeWeek && overview.data?.selectedWeekNumber) {
      navigate(`/training/weeks/${overview.data.selectedWeekNumber}${location.search}`, { replace: true })
    }
  }, [navigate, overview.data?.selectedWeekNumber, routeWeek, location.search])

  const newProgramSheet = (
    <NewProgramSheet onClose={closeNewProgram} open={newProgramSheetOpen} />
  )

  if (overview.isPending) return <TrainingLoading />
  if (overview.isError) {
    return <Alert severity="error">{overview.error.message}</Alert>
  }
  if (!overview.data) {
    return (
      <>
        <NoActiveProgram onNewProgram={openNewProgram} />
        {newProgramSheet}
      </>
    )
  }

  const data = {
    sheetWeekNumbers: [],
    resolvedWeekNumbers: [],
    authoredWeekNumbers: overview.data.availableWeekNumbers,
    ...overview.data,
  }
  const index = data.availableWeekNumbers.indexOf(data.selectedWeekNumber)
  const previous = data.availableWeekNumbers[index - 1]
  const next = data.availableWeekNumbers[index + 1]
  const isCurrent = data.selectedWeekNumber === data.currentWeekNumber
  const latestWeekNumber = Math.max(...data.availableWeekNumbers)
  const isLatestResolvedWeek = !data.currentWeekNumber && data.selectedWeekNumber === latestWeekNumber
  const addWorkoutWeekNumber = data.currentWeekNumber ?? latestWeekNumber + 1
  const canAddWorkout = isCurrent || isLatestResolvedWeek || data.selectedWeekNumber === addWorkoutWeekNumber
  const addWorkoutTo = `/training/weeks/${addWorkoutWeekNumber}/workouts/new`
  const resolved = data.workouts.filter((item) => ['COMPLETED', 'SKIPPED'].includes(item.status)).length
  // A program started from its Sheet pulls weeks from it; Add workout is then only for the member's own.
  const sheetLinked = data.sheetWeekNumbers.length > 0
  const unpulled = sheetLinked && !data.authoredWeekNumbers.includes(data.selectedWeekNumber)

  async function pullWeek(weekNumber, workout = null) {
    setNotice(null)
    setPulling(workout ? `${workout.workoutName} · Week ${weekNumber}` : `Week ${weekNumber}`)
    try {
      const result = await pull.mutateAsync({
        programId: data.program.id,
        weekNumber,
        googleSheetId: workout?.sheetTabId ?? null,
      })
      navigate(`/training/program/import/${result.importId}`, { state: { notice: result.detail } })
    } catch (error) {
      setNotice(error.message)
    } finally {
      setPulling(null)
    }
  }

  async function lifecycle(action, workout) {
    const mutation = action === 'skip' ? skip : restore
    try {
      await mutation.mutateAsync(workout.weekId)
      setNotice(action === 'skip' ? `${workout.workoutName} skipped` : `${workout.workoutName} restored`)
    } catch (error) {
      setNotice(error.message)
    }
  }

  return (
    <Stack spacing={3}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', justifyContent: 'space-between', minWidth: 0 }}>
        <Stack spacing={0.25} sx={{ minWidth: 0 }}>
          <Typography sx={{ color: 'text.secondary', fontSize: '0.6875rem', fontWeight: 750, letterSpacing: '0.09em', textTransform: 'uppercase' }}>
            Active program
          </Typography>
          <Typography component="h1" variant="h4" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {data.program.name}
          </Typography>
        </Stack>
        <IconButton
          aria-label={`${data.program.name} program options`}
          onClick={() => setProgramSheetOpen(true)}
          sx={{ border: 1, borderColor: 'divider', borderRadius: 2, flexShrink: 0, width: 44, height: 44 }}
        >
          <MoreIcon />
        </IconButton>
      </Stack>

      {notice && <Alert role="status" severity="info" onClose={() => setNotice(null)}>{notice}</Alert>}
      {pulling && (
        <Alert role="status" severity="info">Reading {pulling} from the Sheet. This can take a minute.</Alert>
      )}

      {sheetLinked ? (
        <WeekStrip data={data} onSelect={(week) => navigate(`/training/weeks/${week}`)} />
      ) : (
      <Paper component="section" aria-label="Week navigation" variant="outlined" sx={{ px: 1, py: 1.25 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <IconButton
            aria-label="Previous authored week"
            disabled={!previous}
            onClick={() => navigate(`/training/weeks/${previous}`)}
          >
            <ChevronLeftIcon />
          </IconButton>
          <Stack spacing={0.25} sx={{ alignItems: 'center' }} aria-live="polite">
            <Typography sx={{ color: 'text.secondary', fontSize: '0.6875rem', fontWeight: 750, letterSpacing: '0.09em', textTransform: 'uppercase' }}>
              {isCurrent ? 'Current week' : 'Training history'}
            </Typography>
            <Typography component="h2" variant="h6">Week {data.selectedWeekNumber}</Typography>
          </Stack>
          <IconButton
            aria-label="Next authored week"
            disabled={!next}
            onClick={() => navigate(`/training/weeks/${next}`)}
          >
            <ChevronRightIcon />
          </IconButton>
        </Stack>
      </Paper>
      )}

      {!sheetLinked && canAddWorkout && (
        <Button
          onClick={() => setAddWorkoutOpen(true)}
          startIcon={<AddIcon />}
          variant="contained"
          sx={{ width: { xs: '100%', sm: 'auto' }, alignSelf: 'flex-start' }}
        >
          Add workout
        </Button>
      )}

      {!isCurrent && data.currentWeekNumber && (
        <Button
          onClick={() => navigate(`/training/weeks/${data.currentWeekNumber}`)}
          variant="outlined"
          sx={{ alignSelf: 'flex-start' }}
        >
          Current · Week {data.currentWeekNumber}
        </Button>
      )}

      {unpulled ? (
        <UnpulledWeek
          addWorkoutTo={canAddWorkout ? addWorkoutTo : null}
          onPull={() => pullWeek(data.selectedWeekNumber)}
          pending={pull.isPending}
          weekNumber={data.selectedWeekNumber}
        />
      ) : (
      <Box component="section" aria-labelledby="week-workouts-heading">
        <Stack direction="row" spacing={2} sx={{ alignItems: 'baseline', justifyContent: 'space-between', mb: 1.5 }}>
          <Typography id="week-workouts-heading" component="h2" variant="h6">
            Week {data.selectedWeekNumber} workouts
          </Typography>
          {sheetLinked && canAddWorkout ? (
            <Button component={Link} size="small" startIcon={<AddIcon />} to={addWorkoutTo}>
              Add workout
            </Button>
          ) : (
            <Typography color="text.secondary" variant="body2">
              {resolved} of {data.workouts.length} resolved
            </Typography>
          )}
        </Stack>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
          {data.workouts.map((workout) => (
            <WorkoutCard
              key={workout.weekId}
              selectedWeek={data.selectedWeekNumber}
              workout={workout}
              onLifecycle={lifecycle}
              lifecyclePending={skip.isPending || restore.isPending}
              onPullLatest={sheetLinked ? (item) => pullWeek(data.selectedWeekNumber, item) : null}
              pullPending={pull.isPending}
            />
          ))}
        </Box>
        {data.workouts.length === 0 && (
          <Typography color="text.secondary">No workouts yet</Typography>
        )}
      </Box>
      )}

      <ProgramSheet
        onClose={() => setProgramSheetOpen(false)}
        onNewProgram={() => {
          setProgramSheetOpen(false)
          setNewProgramOpen(true)
        }}
        open={programSheetOpen}
        program={data.program}
      />
      {newProgramSheet}

      <AnimatedBottomSheet
        aria-labelledby="add-workout-title"
        open={addWorkoutOpen}
        onClose={() => setAddWorkoutOpen(false)}
        slotProps={{ paper: { 'aria-labelledby': 'add-workout-title' } }}
      >
        <Stack spacing={2.5} sx={{ px: { xs: 2.5, sm: 4 }, pt: 4, pb: 'calc(28px + env(safe-area-inset-bottom))', maxWidth: 600, width: '100%', mx: 'auto' }}>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <Stack spacing={0.5}>
              <Typography id="add-workout-title" component="h2" variant="h5">Add workout</Typography>
              <Typography color="text.secondary" variant="body2">Week {addWorkoutWeekNumber}</Typography>
            </Stack>
            <IconButton aria-label="Close add workout" onClick={() => setAddWorkoutOpen(false)}>
              <CloseIcon />
            </IconButton>
          </Stack>
          <Button
            component={Link}
            to={`/training/weeks/${addWorkoutWeekNumber}/workouts/new`}
            variant="contained"
            size="large"
          >
            Create manually
          </Button>
          <Button component={Link} to="/training/program/import" variant="outlined" size="large">
            Import from Google Sheet
          </Button>
        </Stack>
      </AnimatedBottomSheet>
    </Stack>
  )
}
