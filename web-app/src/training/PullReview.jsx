import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { AddIcon, CheckIcon, SearchIcon } from '@/app/AppIcons'
import ExercisePicker from './ExercisePicker'

const eyebrowSx = {
  color: 'text.secondary',
  fontSize: '0.6875rem',
  fontWeight: 750,
  letterSpacing: '0.09em',
  textTransform: 'uppercase',
}

const executionTypes = [
  ['REPS', 'Reps'],
  ['REPS_PER_SIDE', 'Reps / side'],
  ['DURATION', 'Time'],
]

const fieldLabels = { sets: 'Sets', reps: 'Reps', load: 'Load', rir: 'RIR', tempo: 'Tempo', rest: 'Rest', note: 'Note' }

function reviewState(data) {
  return data.tabs.filter((tab) => tab.decision === 'WORKOUT').map((tab) => ({
    importWeekId: tab.importWeekId,
    tabTitle: tab.tabTitle,
    previouslyPulled: Boolean(tab.previouslyPulled),
    removed: tab.removed ?? [],
    groups: tab.groups.map((group) => ({
      ...group,
      prescriptions: group.prescriptions.map((movement) => ({
        ...movement,
        decision: movement.decision ?? null,
        exerciseId: movement.exerciseId ?? null,
        // An exact name or alias match is proposed by extraction without a decision.
        suggestedExerciseId: movement.known?.exerciseId ?? (movement.decision == null ? movement.exerciseId ?? null : null),
        newExerciseName: movement.newExerciseName ?? movement.movement,
        executionType: movement.executionType ?? null,
        change: movement.change ?? 'NEW',
        changedFields: movement.changedFields ?? [],
      })),
    })),
  }))
}

function isResolved(movement) {
  if (movement.decision === 'EXCLUDE') return true
  if (!movement.executionType) return false
  if (movement.decision === 'MATCH') return Boolean(movement.exerciseId)
  if (movement.decision === 'CREATE') return Boolean(movement.newExerciseName?.trim())
  return false
}

function toRequest(workouts) {
  return workouts.map(({ importWeekId, groups }) => ({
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
        exerciseId: movement.decision === 'CREATE' || movement.decision === 'EXCLUDE' ? null : movement.exerciseId,
        newExerciseName: movement.decision === 'CREATE' ? movement.newExerciseName : null,
        executionType: movement.decision === 'EXCLUDE' ? null : movement.executionType,
        rememberAsAlias: movement.rememberAsAlias,
      })),
    })),
  }))
}

function summary(movement) {
  const volume = movement.sets && movement.reps ? `${movement.sets} × ${movement.reps}` : movement.sets || movement.reps
  return [volume, movement.load, movement.rir ? `RIR ${movement.rir}` : null].filter(Boolean).join(' · ')
}

function ChangeSummary({ workouts }) {
  const pulledBefore = workouts.filter((workout) => workout.previouslyPulled)
  if (pulledBefore.length === 0) return null
  const movements = pulledBefore.flatMap((workout) => workout.groups.flatMap((group) => group.prescriptions))
  const changed = movements.filter((movement) => movement.change === 'CHANGED')
  const added = movements.filter((movement) => movement.change === 'NEW')
  const removed = pulledBefore.flatMap((workout) => workout.removed)
  const unchanged = movements.filter((movement) => movement.change === 'UNCHANGED').length
  const total = changed.length + added.length + removed.length
  if (total === 0) return null

  return (
    <Paper component="section" aria-label="Changes from the Sheet" variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderColor: 'brandAccent.main' }}>
      <Stack spacing={1.5}>
        <Typography component="h2" variant="h6">
          {total} {total === 1 ? 'change' : 'changes'} from the Sheet
        </Typography>
        {changed.map((movement) => (
          <Stack key={movement.movementAddress} spacing={0.5}>
            <Typography sx={{ fontWeight: 700 }}>{movement.movement}</Typography>
            {movement.changedFields.map((change) => (
              <Stack key={change.field} direction="row" spacing={1} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
                <Typography sx={{ ...eyebrowSx, minWidth: 44 }}>{fieldLabels[change.field] ?? change.field}</Typography>
                <Typography color="text.secondary" sx={{ textDecoration: 'line-through' }}>{change.before ?? '—'}</Typography>
                <Typography aria-hidden="true" color="text.secondary">→</Typography>
                <Typography sx={{ color: 'text.heading', fontWeight: 700 }}>{change.after ?? '—'}</Typography>
              </Stack>
            ))}
          </Stack>
        ))}
        {added.map((movement) => (
          <Typography key={movement.movementAddress}><Box component="span" sx={eyebrowSx}>New</Box> {movement.movement}</Typography>
        ))}
        {removed.map((movement, index) => (
          <Typography key={`${movement.exerciseName}-${index}`}>
            <Box component="span" sx={eyebrowSx}>Will be removed</Box> {movement.exerciseName}
          </Typography>
        ))}
        {unchanged > 0 && (
          <Typography color="text.secondary" variant="body2">
            {unchanged} other {unchanged === 1 ? 'movement' : 'movements'} unchanged
          </Typography>
        )}
      </Stack>
    </Paper>
  )
}

function MovementCard({ movement, workoutTitle, exercises, onChange, onSearch }) {
  const [editing, setEditing] = useState(false)
  const knownName = movement.known?.exerciseName
  const suggestedId = movement.known?.exerciseId ?? movement.suggestedExerciseId
  const suggestedName = knownName ?? exercises.find((exercise) => exercise.id === suggestedId)?.name
  const chosenName = movement.decision === 'MATCH'
    ? exercises.find((exercise) => exercise.id === movement.exerciseId)?.name ?? (movement.exerciseId === suggestedId ? suggestedName : null)
    : null
  const proposedType = movement.known?.executionType ?? movement.executionTypeProposal
  const excluded = movement.decision === 'EXCLUDE'

  function matchSuggested() {
    onChange({
      decision: 'MATCH',
      exerciseId: suggestedId,
      // Taking a known exercise also takes the type the member already confirmed for it.
      executionType: movement.executionType ?? movement.known?.executionType ?? null,
    })
  }

  return (
    <Paper component="article" aria-label={movement.movement} variant="outlined" sx={{ p: { xs: 1.75, sm: 2 }, borderColor: excluded ? 'divider' : 'brandAccent.main' }}>
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <Stack sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 750, overflowWrap: 'anywhere' }}>{movement.movement}</Typography>
            <Typography color="text.secondary" variant="body2">
              {[workoutTitle, summary(movement)].filter(Boolean).join(' · ')}
            </Typography>
          </Stack>
          <Button onClick={() => setEditing((value) => !value)} size="small" sx={{ flexShrink: 0 }}>
            {editing ? 'Done' : 'Edit'}
          </Button>
        </Stack>

        {editing && (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
            {['sets', 'reps', 'load', 'rir', 'tempo', 'rest'].map((field) => (
              <TextField
                key={field}
                label={fieldLabels[field]}
                onChange={(event) => onChange({ [field]: event.target.value || null })}
                size="small"
                value={movement[field] ?? ''}
              />
            ))}
            <TextField
              label="Note"
              multiline
              onChange={(event) => onChange({ note: event.target.value || null })}
              size="small"
              sx={{ gridColumn: '1 / -1' }}
              value={movement.note ?? ''}
            />
          </Box>
        )}

        {excluded ? (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography color="text.secondary" variant="body2">Excluded from this week</Typography>
            <Button onClick={() => onChange({ decision: null })} size="small">Include again</Button>
          </Stack>
        ) : (
          <>
            <Stack spacing={0.75}>
              <Typography sx={eyebrowSx}>Exercise</Typography>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {suggestedId && suggestedName && (
                  <Chip
                    color="primary"
                    label={movement.decision === 'MATCH' && movement.exerciseId === suggestedId ? suggestedName : `${suggestedName} · suggested`}
                    onClick={matchSuggested}
                    variant={movement.decision === 'MATCH' && movement.exerciseId === suggestedId ? 'filled' : 'outlined'}
                  />
                )}
                {movement.decision === 'MATCH' && movement.exerciseId !== suggestedId && chosenName && (
                  <Chip color="primary" label={chosenName} onClick={onSearch} variant="filled" />
                )}
                <Chip
                  color="primary"
                  icon={<AddIcon />}
                  label="New exercise"
                  onClick={() => onChange({ decision: 'CREATE', exerciseId: null })}
                  variant={movement.decision === 'CREATE' ? 'filled' : 'outlined'}
                />
                <Chip color="primary" icon={<SearchIcon />} label="Search…" onClick={onSearch} variant="outlined" />
              </Stack>
              {movement.decision === 'CREATE' && (
                <TextField
                  label="New exercise name"
                  onChange={(event) => onChange({ newExerciseName: event.target.value })}
                  size="small"
                  value={movement.newExerciseName}
                />
              )}
              {movement.decision === 'MATCH' && chosenName && chosenName.trim().toLowerCase() !== movement.movement.trim().toLowerCase() && (
                <FormControlLabel
                  control={(
                    <Checkbox
                      checked={movement.rememberAsAlias}
                      onChange={(event) => onChange({ rememberAsAlias: event.target.checked })}
                      size="small"
                    />
                  )}
                  label={`Remember “${movement.movement}” as ${chosenName}`}
                  slotProps={{ typography: { variant: 'body2' } }}
                />
              )}
            </Stack>

            <Stack spacing={0.75}>
              <Typography sx={eyebrowSx}>Logged as</Typography>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {executionTypes.map(([value, label]) => (
                  <Chip
                    key={value}
                    aria-pressed={movement.executionType === value}
                    color="primary"
                    label={proposedType === value && movement.executionType !== value ? `${label} · suggested` : label}
                    onClick={() => onChange({ executionType: value })}
                    variant={movement.executionType === value ? 'filled' : 'outlined'}
                  />
                ))}
              </Stack>
            </Stack>

            <Button color="inherit" onClick={() => onChange({ decision: 'EXCLUDE' })} size="small" sx={{ alignSelf: 'flex-start', color: 'text.secondary' }}>
              Exclude from this week
            </Button>
          </>
        )}
      </Stack>
    </Paper>
  )
}

function ReadyRow({ movement, workoutTitle, exercises, onChangeAgain }) {
  const exerciseName = movement.decision === 'MATCH'
    ? exercises.find((exercise) => exercise.id === movement.exerciseId)?.name ?? movement.known?.exerciseName ?? movement.movement
    : movement.decision === 'CREATE' ? `New: ${movement.newExerciseName}` : 'Excluded'
  const type = executionTypes.find(([value]) => value === movement.executionType)?.[1]

  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', py: 1, borderBottom: 1, borderColor: 'divider' }}>
      <CheckIcon aria-hidden="true" sx={{ color: 'brandAccent.main', fontSize: 20, flexShrink: 0 }} />
      <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 650, overflowWrap: 'anywhere' }}>{movement.movement}</Typography>
        <Typography color="text.secondary" variant="body2">
          {[
            workoutTitle,
            exerciseName.trim().toLowerCase() === movement.movement.trim().toLowerCase() ? null : exerciseName,
            movement.decision === 'EXCLUDE' ? 'Excluded' : type,
          ].filter(Boolean).join(' · ')}
        </Typography>
      </Stack>
      <Button aria-label={`Change ${movement.movement}`} onClick={onChangeAgain} size="small">Change</Button>
    </Stack>
  )
}

/**
 * Phase 5 §4.5: review a pulled week. Rows already confirmed arrive decided, known matches take
 * one tap, and only the rest need a decision. Decisions save as they are made; Apply saves once
 * more and applies.
 */
export default function PullReview({ data, exercises, onAutosave, onApply, applying }) {
  const [workouts, setWorkouts] = useState(() => reviewState(data))
  const [reopened, setReopened] = useState(() => new Set())
  const [pickerTarget, setPickerTarget] = useState(null)
  const [saveError, setSaveError] = useState(null)
  const timer = useRef(null)
  const latest = useRef(workouts)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  function save(next) {
    return onAutosave(toRequest(next)).then(
      () => setSaveError(null),
      (error) => setSaveError(error.message),
    )
  }

  function commit(next) {
    latest.current = next
    setWorkouts(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => save(latest.current), 600)
  }

  function update(key, changes) {
    commit(latest.current.map((workout) => ({
      ...workout,
      groups: workout.groups.map((group) => ({
        ...group,
        prescriptions: group.prescriptions.map((movement) => (
          `${workout.importWeekId}:${movement.movementAddress}` === key ? { ...movement, ...changes } : movement
        )),
      })),
    })))
  }

  const rows = workouts.flatMap((workout) => workout.groups.flatMap((group) => group.prescriptions.map((movement) => ({
    key: `${workout.importWeekId}:${movement.movementAddress}`,
    workoutTitle: workouts.length > 1 ? workout.tabTitle : null,
    movement,
  }))))
  const pendingKnown = rows.filter(({ movement }) => movement.decision == null && movement.known)
  const open = rows.filter(({ key, movement }) => !isResolved(movement) || reopened.has(key))
  const ready = rows.filter(({ key, movement }) => isResolved(movement) && !reopened.has(key))
  const left = rows.filter(({ movement }) => !isResolved(movement)).length
  const weekNumber = data.selectedWeekNumber
  const matchesSheet = workouts.every((workout) => workout.previouslyPulled && workout.removed.length === 0)
    && rows.every(({ movement }) => movement.change === 'UNCHANGED' && isResolved(movement))

  function acceptKnown() {
    const keys = new Set(pendingKnown.map(({ key }) => key))
    commit(latest.current.map((workout) => ({
      ...workout,
      groups: workout.groups.map((group) => ({
        ...group,
        prescriptions: group.prescriptions.map((movement) => (
          keys.has(`${workout.importWeekId}:${movement.movementAddress}`)
            ? { ...movement, decision: 'MATCH', exerciseId: movement.known.exerciseId, executionType: movement.known.executionType }
            : movement
        )),
      })),
    })))
  }

  async function apply() {
    window.clearTimeout(timer.current)
    try {
      await onAutosave(toRequest(latest.current))
    } catch (error) {
      setSaveError(error.message)
      return
    }
    onApply()
  }

  if (matchesSheet) {
    return (
      <Paper variant="outlined" sx={{ p: { xs: 2.25, sm: 3 }, bgcolor: 'highlight.main', borderColor: 'brandAccent.main' }}>
        <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Typography component="h2" variant="h6">Week {weekNumber} matches the Sheet</Typography>
          <Typography color="text.secondary" variant="body2">Nothing changed since the last pull.</Typography>
          {saveError && <Alert severity="error">{saveError}</Alert>}
          <Button disabled={applying} onClick={apply} variant="contained">Done</Button>
        </Stack>
      </Paper>
    )
  }

  return (
    <Stack spacing={2.5}>
      <ChangeSummary workouts={workouts} />

      {pendingKnown.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2, bgcolor: 'highlight.main', borderColor: 'brandAccent.main' }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <CheckIcon aria-hidden="true" sx={{ color: 'primary.main' }} />
            <Stack sx={{ flexGrow: 1 }}>
              <Typography sx={{ fontWeight: 700 }}>
                {pendingKnown.length} {pendingKnown.length === 1 ? 'movement matches an exercise' : 'movements match exercises'} you already have
              </Typography>
            </Stack>
            <Button onClick={acceptKnown} sx={{ flexShrink: 0, whiteSpace: 'nowrap' }} variant="contained">Accept all</Button>
          </Stack>
        </Paper>
      )}

      {open.length > 0 && (
        <Stack component="section" aria-label="Needs a decision" spacing={1.25}>
          <Typography sx={eyebrowSx}>Needs a decision · {left}</Typography>
          {open.map(({ key, movement, workoutTitle }) => (
            <MovementCard
              key={key}
              exercises={exercises}
              movement={movement}
              onChange={(changes) => update(key, changes)}
              onSearch={() => setPickerTarget(key)}
              workoutTitle={workoutTitle}
            />
          ))}
        </Stack>
      )}

      {ready.length > 0 && (
        <Stack component="section" aria-label="Ready" spacing={0}>
          <Typography sx={{ ...eyebrowSx, mb: 0.5 }}>Ready · {ready.length}</Typography>
          {ready.map(({ key, movement, workoutTitle }) => (
            <ReadyRow
              key={key}
              exercises={exercises}
              movement={movement}
              onChangeAgain={() => setReopened((current) => new Set(current).add(key))}
              workoutTitle={workoutTitle}
            />
          ))}
        </Stack>
      )}

      {saveError && <Alert severity="error">{saveError}</Alert>}
      <Button disabled={left > 0 || applying} onClick={apply} size="large" variant="contained">
        {left > 0 ? `Apply Week ${weekNumber} · ${left} left` : `Apply Week ${weekNumber}`}
      </Button>

      <ExercisePicker
        exercises={exercises}
        onClose={() => setPickerTarget(null)}
        onCreate={(name) => {
          update(pickerTarget, { decision: 'CREATE', exerciseId: null, newExerciseName: name })
          setPickerTarget(null)
        }}
        onSelect={(exercise) => {
          update(pickerTarget, { decision: 'MATCH', exerciseId: exercise.id })
          setPickerTarget(null)
        }}
        open={Boolean(pickerTarget)}
        selectedExerciseId={rows.find(({ key }) => key === pickerTarget)?.movement.exerciseId ?? null}
      />
    </Stack>
  )
}
