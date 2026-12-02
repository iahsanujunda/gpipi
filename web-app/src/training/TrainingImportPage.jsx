import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  FormControlLabel,
  MenuItem,
  Paper,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArrowBackIcon, SheetIcon } from '@/app/AppIcons'
import ExercisePicker, { ExerciseField } from './ExercisePicker'
import {
  useApplyTrainingImport,
  useChooseTrainingImportWeek,
  useConnectGoogle,
  useDisconnectGoogle,
  useExtractTrainingImport,
  useGoogleTrainingStatus,
  useGoogleSheets,
  useSaveTrainingImportMapping,
  useSaveTrainingImportReview,
  useStartTrainingImport,
  useTrainingExercises,
  useTrainingImport,
  useTrainingOverview,
} from './queries'

function stepLabel(state, hasMapping) {
  if (state === 'REVIEW') return 'Review extracted week'
  if (state === 'EXTRACTING') return 'Extracting prescriptions'
  if (state === 'APPLIED') return 'Applied'
  if (hasMapping) return 'Ready to extract'
  return 'Choose and confirm one week'
}

function LoadingImport() {
  return (
    <Stack aria-label="Loading training import" role="status" spacing={2}>
      <Skeleton width={240} height={48} />
      <Skeleton variant="rounded" height={110} />
      <Skeleton variant="rounded" height={220} />
    </Stack>
  )
}

function GoogleConnection({ status, onConnect, onDisconnect, pending }) {
  if (!status.configured) {
    return (
      <Alert severity="warning">
        Google import is not configured on the server. Missing: {status.missingConfiguration.join(', ')}.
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

function GoogleSheetSelector({ onChoose, onDisconnect, pending }) {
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

function MappingEditor({ choice, onSubmit, pending }) {
  const [tabs, setTabs] = useState(() => choice.tabs.map((tab) => {
    const matchingWorkout = choice.workouts.find((workout) => (
      workout.name.trim().toLowerCase() === tab.tabTitle.trim().toLowerCase()
    ))
    const workout = tab.present && matchingWorkout
    return {
      ...tab,
      decision: tab.present ? 'WORKOUT' : 'EXCLUDE',
      targetWorkoutId: workout?.id ?? '',
      newWorkoutName: workout ? '' : tab.tabTitle,
      targetMode: workout ? 'existing' : 'new',
      executionBoundaryColumn: tab.executionBoundaryColumn ?? '',
      executionHeaderAddress: tab.executionHeaderAddress ?? '',
      executionHeaderValue: tab.executionHeaderValue ?? '',
    }
  }))

  function update(index, changes) {
    setTabs((current) => current.map((tab, tabIndex) => tabIndex === index ? { ...tab, ...changes } : tab))
  }

  function submit(event) {
    event.preventDefault()
    onSubmit(tabs.map((tab) => ({
      googleSheetId: tab.googleSheetId,
      decision: tab.decision,
      targetWorkoutId: tab.decision === 'WORKOUT' && tab.targetMode === 'existing' ? tab.targetWorkoutId || null : null,
      newWorkoutName: tab.decision === 'WORKOUT' && tab.targetMode === 'new' ? tab.newWorkoutName : null,
      startRow: tab.decision === 'WORKOUT' ? Number(tab.startRow) : null,
      endRow: tab.decision === 'WORKOUT' ? Number(tab.endRow) : null,
      executionBoundaryColumn: tab.decision === 'WORKOUT' ? Number(tab.executionBoundaryColumn) : null,
      executionHeaderAddress: tab.decision === 'WORKOUT' ? tab.executionHeaderAddress : null,
      executionHeaderValue: tab.decision === 'WORKOUT' ? tab.executionHeaderValue : null,
    })))
  }

  return (
    <Stack component="form" onSubmit={submit} spacing={2.5}>
      <Alert severity="info">
        Only Week {choice.selectedWeekNumber} will cross into the app. Other weeks are not extracted, compared, or stored.
      </Alert>
      {tabs.map((tab, index) => (
        <Paper key={tab.googleSheetId} component="section" variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <SheetIcon color="primary" />
              <Stack sx={{ minWidth: 0 }}>
                <Typography component="h3" variant="h6">{tab.tabTitle}</Typography>
                <Typography color="text.secondary" variant="body2">
                  {tab.present ? `Proposed rows ${tab.startRow}–${tab.endRow}` : `Week ${choice.selectedWeekNumber} not found`}
                </Typography>
              </Stack>
            </Stack>
            <TextField
              label="Tab decision"
              onChange={(event) => update(index, { decision: event.target.value })}
              select
              value={tab.decision}
            >
              <MenuItem value="WORKOUT" disabled={!tab.present}>Include as workout</MenuItem>
              <MenuItem value="EXCLUDE">Exclude this tab</MenuItem>
            </TextField>
            {tab.decision === 'WORKOUT' && (
              <Stack spacing={2}>
                <TextField
                  label="Workout mapping"
                  onChange={(event) => update(index, { targetMode: event.target.value })}
                  select
                  value={tab.targetMode}
                >
                  <MenuItem value="existing">Existing workout</MenuItem>
                  <MenuItem value="new">Create a new workout</MenuItem>
                </TextField>
                {tab.targetMode === 'existing' ? (
                  <TextField
                    label="Target workout"
                    onChange={(event) => update(index, { targetWorkoutId: event.target.value })}
                    required
                    select
                    value={tab.targetWorkoutId}
                  >
                    {choice.workouts.map((workout) => <MenuItem key={workout.id} value={workout.id}>{workout.name}</MenuItem>)}
                  </TextField>
                ) : (
                  <TextField label="New workout name" onChange={(event) => update(index, { newWorkoutName: event.target.value })} required value={tab.newWorkoutName} />
                )}
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
                  <TextField label="Start row" onChange={(event) => update(index, { startRow: event.target.value })} required type="number" value={tab.startRow ?? ''} />
                  <TextField label="End row" onChange={(event) => update(index, { endRow: event.target.value })} required type="number" value={tab.endRow ?? ''} />
                  <TextField label="First execution column" onChange={(event) => update(index, { executionBoundaryColumn: event.target.value })} required type="number" value={tab.executionBoundaryColumn} />
                </Box>
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '1fr 2fr' }, gap: 1.5 }}>
                  <TextField label="Execution header cell" onChange={(event) => update(index, { executionHeaderAddress: event.target.value.toUpperCase() })} required value={tab.executionHeaderAddress} />
                  <TextField label="Execution header text" onChange={(event) => update(index, { executionHeaderValue: event.target.value })} required value={tab.executionHeaderValue} />
                </Box>
                {tab.boundaryAmbiguous && <Alert severity="warning">Confirm the execution boundary. The Sheet did not contain one unambiguous Eksekusi or Realisasi header.</Alert>}
              </Stack>
            )}
          </Stack>
        </Paper>
      ))}
      <Button disabled={pending} type="submit" variant="contained" sx={{ alignSelf: { sm: 'flex-end' } }}>
        Confirm Week {choice.selectedWeekNumber} scope
      </Button>
    </Stack>
  )
}

function reviewState(importData) {
  return importData.tabs.filter((tab) => tab.decision === 'WORKOUT').map((tab) => ({
    importWeekId: tab.importWeekId,
    tabTitle: tab.tabTitle,
    groups: tab.groups.map((group) => ({
      ...group,
      prescriptions: group.prescriptions.map((movement) => ({
        ...movement,
        suggestedExerciseId: movement.exerciseId ?? null,
        decision: movement.decision ?? '',
        exerciseId: movement.decision === 'MATCH' ? movement.exerciseId ?? '' : '',
        newExerciseName: movement.newExerciseName ?? movement.movement,
        executionType: movement.executionType ?? '',
      })),
    })),
  }))
}

function ReviewEditor({ data, exercises, onSave, onApply, saving, applying }) {
  const [workouts, setWorkouts] = useState(() => reviewState(data))
  const [pickerTarget, setPickerTarget] = useState(null)
  const pickerMovement = pickerTarget
    ? workouts[pickerTarget[0]]?.groups[pickerTarget[1]]?.prescriptions[pickerTarget[2]]
    : null

  function chooseFromPicker(changes) {
    updateMovement(...pickerTarget, changes)
    setPickerTarget(null)
  }
  const allResolved = workouts.every((workout) => workout.groups.every((group) => group.prescriptions.every((movement) => (
    movement.decision === 'EXCLUDE'
      || (movement.executionType && (
        (movement.decision === 'MATCH' && movement.exerciseId)
        || (movement.decision === 'CREATE' && movement.newExerciseName.trim())
      ))
  ))))
  const persisted = data.tabs.filter((tab) => tab.decision === 'WORKOUT').every((tab) => (
    tab.groups.every((group) => group.prescriptions.every((movement) => movement.decision))
  ))

  function updateMovement(workoutIndex, groupIndex, movementIndex, changes) {
    setWorkouts((current) => current.map((workout, wi) => wi !== workoutIndex ? workout : {
      ...workout,
      groups: workout.groups.map((group, gi) => gi !== groupIndex ? group : {
        ...group,
        prescriptions: group.prescriptions.map((movement, mi) => mi === movementIndex ? { ...movement, ...changes } : movement),
      }),
    }))
  }

  function save() {
    onSave(workouts.map(({ importWeekId, groups }) => ({
      importWeekId,
      groups: groups.map((group) => ({
        label: group.label,
        labelAddress: group.labelAddress,
        kind: group.kind,
        prescriptions: group.prescriptions.map((movement) => ({
          movement: movement.movement,
          movementAddress: movement.movementAddress,
          demoUrl: movement.demoUrl,
          sets: movement.sets,
          rest: movement.rest,
          reps: movement.reps,
          load: movement.load,
          rir: movement.rir,
          tempo: movement.tempo,
          note: movement.note,
          sourceCells: movement.sourceCells,
          decision: movement.decision,
          exerciseId: movement.decision === 'MATCH' ? movement.exerciseId : null,
          newExerciseName: movement.decision === 'CREATE' ? movement.newExerciseName : null,
          executionType: movement.decision === 'EXCLUDE' ? null : movement.executionType,
          rememberAsAlias: movement.rememberAsAlias,
        })),
      })),
    })))
  }

  return (
    <Stack spacing={2.5}>
      <Alert severity="info">
        No session or performed set will be created. Confirm every movement before Apply.
      </Alert>
      {workouts.map((workout, workoutIndex) => (
        <Paper key={workout.importWeekId} component="section" variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
          <Stack spacing={2.5}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'space-between' }}>
              <Typography component="h2" variant="h6">{workout.tabTitle}</Typography>
              <Chip label={`Week ${data.selectedWeekNumber} only`} />
            </Stack>
            {workout.groups.map((group, groupIndex) => (
              <Box key={group.labelAddress} component="section" sx={{ borderTop: 1, borderColor: 'divider', pt: 2 }}>
                <Stack spacing={2}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Typography component="h3" sx={{ color: 'text.heading', fontWeight: 700 }}>{group.label}</Typography>
                    <Chip label={group.kind.replace('_', ' ')} size="small" />
                  </Stack>
                  {group.prescriptions.map((movement, movementIndex) => {
                    const suggested = movement.suggestedExerciseId
                      ? exercises.find((exercise) => exercise.id === movement.suggestedExerciseId)?.name
                      : null
                    return (
                      <Paper key={movement.movementAddress} variant="outlined" sx={{ p: { xs: 1.75, sm: 2 }, bgcolor: 'background.default' }}>
                        <Stack spacing={1.75}>
                          <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 750 }}>{movement.movement}</Typography>
                            <Typography color="text.secondary" variant="caption">{movement.movementAddress}</Typography>
                          </Stack>
                          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.25 }}>
                            {['sets', 'reps', 'load', 'rir', 'tempo', 'rest'].map((field) => (
                              <TextField
                                key={field}
                                label={field[0].toUpperCase() + field.slice(1)}
                                maxRows={4}
                                minRows={1}
                                multiline
                                onChange={(event) => updateMovement(workoutIndex, groupIndex, movementIndex, { [field]: event.target.value || null })}
                                size="small"
                                value={movement[field] ?? ''}
                              />
                            ))}
                          </Box>
                          <TextField
                            label="Demo URL"
                            onChange={(event) => updateMovement(workoutIndex, groupIndex, movementIndex, { demoUrl: event.target.value || null })}
                            size="small"
                            type="url"
                            value={movement.demoUrl ?? ''}
                          />
                          <TextField
                            label="Prescription note"
                            minRows={4}
                            multiline
                            onChange={(event) => updateMovement(workoutIndex, groupIndex, movementIndex, { note: event.target.value || null })}
                            size="small"
                            value={movement.note ?? ''}
                          />
                          <TextField
                            helperText={suggested ? `Suggested match: ${suggested}. Choose it explicitly if correct.` : 'Every movement requires an explicit decision.'}
                            label="Exercise decision"
                            onChange={(event) => updateMovement(workoutIndex, groupIndex, movementIndex, { decision: event.target.value, exerciseId: '' })}
                            required
                            select
                            value={movement.decision}
                          >
                            <MenuItem value="" disabled>Choose…</MenuItem>
                            <MenuItem value="MATCH">Match existing exercise</MenuItem>
                            <MenuItem value="CREATE">Create new exercise</MenuItem>
                            <MenuItem value="EXCLUDE">Exclude movement</MenuItem>
                          </TextField>
                          {movement.decision === 'MATCH' && (
                            <ExerciseField
                              label="Existing exercise"
                              onClick={() => setPickerTarget([workoutIndex, groupIndex, movementIndex])}
                              value={exercises.find((exercise) => exercise.id === movement.exerciseId)?.name}
                            />
                          )}
                          {movement.decision === 'CREATE' && (
                            <TextField label="New exercise name" onChange={(event) => updateMovement(workoutIndex, groupIndex, movementIndex, { newExerciseName: event.target.value })} required value={movement.newExerciseName} />
                          )}
                          {movement.decision !== 'EXCLUDE' && movement.decision && (
                            <TextField
                              helperText={movement.executionTypeProposal ? `Model suggestion: ${movement.executionTypeProposal.replaceAll('_', ' ').toLowerCase()}. Confirm it explicitly.` : 'No model suggestion was available.'}
                              label="Execution type — confirm"
                              onChange={(event) => updateMovement(workoutIndex, groupIndex, movementIndex, { executionType: event.target.value })}
                              required
                              select
                              value={movement.executionType}
                            >
                              <MenuItem value="" disabled>Choose…</MenuItem>
                              <MenuItem value="REPS">Reps</MenuItem>
                              <MenuItem value="REPS_PER_SIDE">Reps per side</MenuItem>
                              <MenuItem value="DURATION">Duration</MenuItem>
                            </TextField>
                          )}
                          {movement.decision !== 'EXCLUDE' && movement.decision && (
                            <FormControlLabel
                              control={<Checkbox checked={movement.rememberAsAlias} onChange={(event) => updateMovement(workoutIndex, groupIndex, movementIndex, { rememberAsAlias: event.target.checked })} />}
                              label="Remember the Sheet spelling as an alias"
                            />
                          )}
                        </Stack>
                      </Paper>
                    )
                  })}
                </Stack>
              </Box>
            ))}
          </Stack>
        </Paper>
      ))}
      <ExercisePicker
        exercises={exercises}
        onClose={() => setPickerTarget(null)}
        onCreate={(name) => chooseFromPicker({ decision: 'CREATE', exerciseId: '', newExerciseName: name })}
        onSelect={(exercise) => chooseFromPicker({ decision: 'MATCH', exerciseId: exercise.id })}
        open={Boolean(pickerTarget)}
        selectedExerciseId={pickerMovement?.exerciseId || null}
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
        <Button disabled={!allResolved || saving} onClick={save} variant="outlined">Save reviewed week</Button>
        <Button disabled={!persisted || applying} onClick={onApply} variant="contained">
          Apply Week {data.selectedWeekNumber}
        </Button>
      </Stack>
    </Stack>
  )
}

export default function TrainingImportPage() {
  const navigate = useNavigate()
  const { importId } = useParams()
  const [searchParams] = useSearchParams()
  const status = useGoogleTrainingStatus()
  const overview = useTrainingOverview()
  const exercises = useTrainingExercises()
  const importQuery = useTrainingImport(importId)
  const connect = useConnectGoogle('/training/program/import')
  const disconnect = useDisconnectGoogle()
  const start = useStartTrainingImport()
  const choose = useChooseTrainingImportWeek()
  const saveMapping = useSaveTrainingImportMapping()
  const extract = useExtractTrainingImport()
  const saveReview = useSaveTrainingImportReview()
  const apply = useApplyTrainingImport()
  const [selection, setSelection] = useState(null)
  const [choice, setChoice] = useState(null)
  const [error, setError] = useState(searchParams.get('reason'))
  const refetchStatus = status.refetch

  useEffect(() => {
    if (searchParams.get('google') === 'connected') refetchStatus()
  }, [searchParams, refetchStatus])

  const data = importQuery.data
  const hasMapping = data?.tabs.some((tab) => tab.decision === 'WORKOUT' && tab.importWeekId)
  const pending = start.isPending || choose.isPending || saveMapping.isPending || extract.isPending || saveReview.isPending || apply.isPending
  const title = useMemo(
    () => data
      ? `${data.programName} · Week ${data.selectedWeekNumber ?? '—'}`
      : status.data?.connected ? 'Choose a Sheet' : 'Import from Google Sheet',
    [data, status.data?.connected],
  )

  if (status.isPending || overview.isPending || (importId && importQuery.isPending)) return <LoadingImport />
  if (status.isError || overview.isError || importQuery.isError) {
    return <Alert severity="error">{status.error?.message ?? overview.error?.message ?? importQuery.error?.message}</Alert>
  }
  if (!overview.data) {
    return <Alert severity="info">Create or activate a training program before importing a Sheet.</Alert>
  }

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
      const result = await start.mutateAsync({ programId: overview.data.program.id, selectionToken })
      setSelection(result)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function chooseWeek(weekNumber) {
    setError(null)
    try {
      const result = await choose.mutateAsync({ importId: importId ?? selection.importId, weekNumber })
      setChoice(result)
      if (!importId) navigate(`/training/program/import/${result.importId}`)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function confirmMapping(tabs) {
    setError(null)
    try {
      await saveMapping.mutateAsync({ importId, tabs })
      setChoice(null)
      await importQuery.refetch()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function runExtraction() {
    setError(null)
    try {
      await extract.mutateAsync(importId)
      await importQuery.refetch()
    } catch (requestError) {
      setError(requestError.message)
      await importQuery.refetch()
    }
  }

  async function saveReviewed(workouts) {
    setError(null)
    try {
      await saveReview.mutateAsync({ importId, workouts })
      await importQuery.refetch()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function applyWeek() {
    setError(null)
    try {
      const result = await apply.mutateAsync(importId)
      navigate(`/training/weeks/${result.weekNumber}`)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <Stack spacing={3} sx={{ containerType: 'inline-size' }}>
      <Button
        component={Link}
        startIcon={<ArrowBackIcon />}
        sx={{ alignSelf: 'flex-start' }}
        to={`/training/weeks/${overview.data?.currentWeekNumber ?? overview.data?.selectedWeekNumber ?? 1}`}
      >
        Training
      </Button>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ justifyContent: 'space-between' }}>
        <Typography component="h1" variant="h4">{title}</Typography>
        {data && <Chip label={stepLabel(data.state, hasMapping)} sx={{ alignSelf: 'flex-start' }} />}
      </Stack>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {data?.errorDetail && <Alert severity="error">{data.errorDetail}</Alert>}

      {!status.data.connected && (
        <GoogleConnection status={status.data} onConnect={connectGoogle} onDisconnect={() => {}} pending={connect.isPending} />
      )}

      {status.data.connected && !data && (
        <Stack spacing={2.5}>
          {!selection ? (
            <GoogleSheetSelector
              onChoose={chooseSheet}
              onDisconnect={async () => { await disconnect.mutateAsync(); status.refetch() }}
              pending={pending || disconnect.isPending}
            />
          ) : (
            <Paper component="section" variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
              <Stack spacing={2}>
                {selection.replacesLinkedSheet && (
                  <Alert severity="warning">
                    Applying this import will replace the program’s linked Sheet. Existing provenance remains attached to its original import history.
                  </Alert>
                )}
                <Typography component="h2" variant="h6">Choose one week from {selection.spreadsheetTitle}</Typography>
                <Stack aria-label="Weeks available to import" spacing={0.75}>
                  {[...selection.availableWeekNumbers].sort((left, right) => left - right).map((week) => (
                    <Button
                      key={week}
                      onClick={() => chooseWeek(week)}
                      sx={{ justifyContent: 'flex-start', minHeight: 44, px: 2 }}
                      variant="outlined"
                    >
                      Week {week}
                    </Button>
                  ))}
                </Stack>
              </Stack>
            </Paper>
          )}
        </Stack>
      )}

      {data && !data.selectedWeekNumber && !choice && (
        <Alert severity="info">The week list is intentionally transient. Select the Sheet again to restart discovery.</Alert>
      )}

      {data?.selectedWeekNumber && !hasMapping && !choice && data.state !== 'REVIEW' && (
        <Paper component="section" variant="outlined" sx={{ p: { xs: 2.25, sm: 3 } }}>
          <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
            <Typography component="h2" variant="h6">Week {data.selectedWeekNumber} still needs scope confirmation</Typography>
            <Typography color="text.secondary" variant="body2">Reload only this week’s tab and boundary proposals. This is a manual Google read.</Typography>
            <Button disabled={pending} onClick={() => chooseWeek(data.selectedWeekNumber)} variant="contained">Load Week {data.selectedWeekNumber} details</Button>
          </Stack>
        </Paper>
      )}

      {choice && <MappingEditor choice={choice} onSubmit={confirmMapping} pending={pending} />}

      {data && hasMapping && data.state !== 'REVIEW' && data.state !== 'APPLIED' && !choice && (
        <Paper component="section" variant="outlined" sx={{ p: { xs: 2.25, sm: 3 } }}>
          <Stack spacing={1.75} sx={{ alignItems: 'flex-start' }}>
            <Typography component="h2" variant="h6">Week {data.selectedWeekNumber} scope confirmed</Typography>
            {data.tabs.filter((tab) => tab.decision === 'WORKOUT').map((tab) => (
              <Typography key={tab.googleSheetId} color="text.secondary" variant="body2">
                {tab.tabTitle} · rows {tab.startRow}–{tab.endRow} · execution begins column {tab.executionBoundaryColumn}
              </Typography>
            ))}
            <Button disabled={pending} onClick={runExtraction} variant="contained">
              {extract.isPending ? <><CircularProgress color="inherit" size={18} sx={{ mr: 1 }} /> Extracting Week {data.selectedWeekNumber}</> : `Extract Week ${data.selectedWeekNumber}`}
            </Button>
          </Stack>
        </Paper>
      )}

      {data?.state === 'REVIEW' && (
        <ReviewEditor
          applying={apply.isPending}
          data={data}
          exercises={exercises.data ?? []}
          onApply={applyWeek}
          onSave={saveReviewed}
          saving={saveReview.isPending}
        />
      )}
    </Stack>
  )
}
