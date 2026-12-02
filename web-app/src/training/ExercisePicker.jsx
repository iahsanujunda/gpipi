import { useId, useState } from 'react'
import {
  ButtonBase,
  Dialog,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import AnimatedBottomSheet from '@/components/AnimatedBottomSheet'
import { AddIcon, CheckIcon, ChevronDownIcon, CloseIcon, SearchIcon } from '@/app/AppIcons'
import { searchExercises } from './exerciseSearch'

const sectionLabelSx = {
  color: 'text.secondary',
  fontSize: '0.6875rem',
  fontWeight: 750,
  letterSpacing: '0.09em',
  textTransform: 'uppercase',
}

const rowSx = {
  width: '100%',
  minHeight: 52,
  px: 2,
  py: 1,
  border: 1,
  borderColor: 'divider',
  borderRadius: 2,
  bgcolor: 'background.paper',
  justifyContent: 'flex-start',
  textAlign: 'left',
  gap: 1.5,
  transition: 'transform 160ms ease, border-color 160ms ease',
  '&:hover': { borderColor: 'primary.main' },
  '&:active': { transform: 'scale(0.98)' },
}

function ExerciseRow({ row, selected, onSelect }) {
  return (
    <ButtonBase aria-pressed={selected} onClick={() => onSelect(row.exercise)} sx={rowSx}>
      <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{row.exercise.name}</Typography>
        {row.alias && (
          <Typography color="text.secondary" variant="body2" sx={{ overflowWrap: 'anywhere' }}>
            Also “{row.alias}”
          </Typography>
        )}
      </Stack>
      {selected && <CheckIcon aria-hidden="true" sx={{ color: 'primary.main', flexShrink: 0 }} />}
    </ButtonBase>
  )
}

function ExerciseSection({ label, rows, selectedExerciseId, onSelect }) {
  const id = useId()
  if (rows.length === 0) return null
  return (
    <Stack component="section" aria-labelledby={id} spacing={1}>
      <Typography id={id} sx={sectionLabelSx}>{label}</Typography>
      {rows.map((row) => (
        <ExerciseRow
          key={row.exercise.id}
          onSelect={onSelect}
          row={row}
          selected={row.exercise.id === selectedExerciseId}
        />
      ))}
    </Stack>
  )
}

/**
 * Searchable exercise chooser: a bottom sheet on phones, a dialog from medium widths.
 * Creating is offered on top whenever the typed text names no exercise or alias exactly;
 * the parent still owns what "create" means (usually a reviewed new-exercise name).
 */
export default function ExercisePicker({
  open,
  onClose,
  exercises,
  selectedExerciseId = null,
  onSelect,
  onCreate,
}) {
  const theme = useTheme()
  const mobile = useMediaQuery(theme.breakpoints.down('md'))
  const titleId = useId()
  const [query, setQuery] = useState('')
  const { program, others, exact } = searchExercises(exercises, query)
  const trimmed = query.trim()
  const nothingFound = program.length === 0 && others.length === 0

  const surface = (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <Stack spacing={1.75} sx={{ flexShrink: 0, px: { xs: 2.5, sm: 3 }, pt: 3.5, pb: 1.75 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography id={titleId} component="h2" variant="h5">Choose exercise</Typography>
          <IconButton aria-label="Close exercise picker" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </Stack>
        <TextField
          autoFocus
          label="Search exercises"
          onChange={(event) => setQuery(event.target.value)}
          slotProps={{
            htmlInput: { autoComplete: 'off', enterKeyHint: 'search' },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon aria-hidden="true" sx={{ color: 'text.secondary' }} />
                </InputAdornment>
              ),
            },
          }}
          value={query}
        />
      </Stack>

      <Stack
        spacing={2.25}
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          px: { xs: 2.5, sm: 3 },
          pt: 0.5,
          pb: 'calc(24px + env(safe-area-inset-bottom))',
        }}
      >
        {trimmed && !exact && (
          <ButtonBase
            onClick={() => onCreate(trimmed)}
            sx={{ ...rowSx, bgcolor: 'highlight.main', borderColor: 'brandAccent.main', color: 'primary.main' }}
          >
            <AddIcon aria-hidden="true" />
            <Typography sx={{ fontWeight: 750, overflowWrap: 'anywhere' }}>Create “{trimmed}”</Typography>
          </ButtonBase>
        )}

        <ExerciseSection
          label="This program"
          onSelect={onSelect}
          rows={program}
          selectedExerciseId={selectedExerciseId}
        />
        <ExerciseSection
          label={program.length > 0 ? 'Other exercises' : 'All exercises'}
          onSelect={onSelect}
          rows={others}
          selectedExerciseId={selectedExerciseId}
        />

        {nothingFound && (
          <Typography color="text.secondary" variant="body2">
            {trimmed ? `No exercise matches “${trimmed}”.` : 'No exercises yet. Type a name to create one.'}
          </Typography>
        )}
        <Typography color="text.secondary" variant="caption" sx={{ textAlign: 'center' }}>
          Searches names and confirmed Sheet spellings.
        </Typography>
      </Stack>
    </Stack>
  )

  const resetSearch = () => setQuery('')

  if (mobile) {
    return (
      <AnimatedBottomSheet
        open={open}
        onClose={onClose}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-labelledby': titleId,
            sx: {
              '--bottom-sheet-feature-max-height': '100dvh',
              height: 'min(680px, calc(100dvh - 48px))',
              display: 'flex',
              flexDirection: 'column',
            },
          },
          transition: { onExited: resetSearch },
        }}
      >
        {surface}
      </AnimatedBottomSheet>
    )
  }

  return (
    <Dialog
      aria-labelledby={titleId}
      fullWidth
      maxWidth="sm"
      onClose={onClose}
      open={open}
      slotProps={{
        backdrop: { sx: { bgcolor: 'scrim.main' } },
        paper: { sx: { height: 'min(640px, 80vh)' } },
        transition: { onExited: resetSearch },
      }}
    >
      {surface}
    </Dialog>
  )
}

/** A form field that shows the chosen exercise and opens the picker. */
export function ExerciseField({ label = 'Exercise', value, placeholder = 'Choose exercise', disabled, onClick }) {
  return (
    <ButtonBase
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={onClick}
      sx={{
        width: '100%',
        minHeight: 56,
        px: 1.75,
        py: 1,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        bgcolor: 'background.paper',
        justifyContent: 'space-between',
        textAlign: 'left',
        gap: 1,
        '&:hover': { borderColor: 'text.primary' },
        '&.Mui-focusVisible': { borderColor: 'primary.main', boxShadow: (t) => `inset 0 0 0 1px ${t.palette.primary.main}` },
      }}
    >
      <Stack sx={{ minWidth: 0 }}>
        <Typography color="text.secondary" sx={{ fontSize: '0.75rem' }}>{label}</Typography>
        <Typography
          color={value ? 'text.primary' : 'text.secondary'}
          sx={{ fontWeight: value ? 650 : 400, overflowWrap: 'anywhere' }}
        >
          {value || placeholder}
        </Typography>
      </Stack>
      <ChevronDownIcon aria-hidden="true" sx={{ color: 'text.secondary', flexShrink: 0 }} />
    </ButtonBase>
  )
}
