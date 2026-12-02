import { useId, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  IconButton,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material'
import { useNavigate } from 'react-router'
import AnimatedBottomSheet from '@/components/AnimatedBottomSheet'
import {
  AddIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  EditIcon,
  SheetIcon,
  SwapIcon,
} from '@/app/AppIcons'
import { useActivateTrainingProgram, useTrainingPrograms } from './queries'

const sectionLabelSx = {
  color: 'text.secondary',
  fontSize: '0.6875rem',
  fontWeight: 750,
  letterSpacing: '0.09em',
  textTransform: 'uppercase',
}

const rowSx = {
  width: '100%',
  minHeight: 64,
  px: 2,
  py: 1.25,
  border: 1,
  borderColor: 'divider',
  borderRadius: 2,
  bgcolor: 'background.paper',
  justifyContent: 'flex-start',
  textAlign: 'left',
  gap: 1.5,
}

function formatDay(value) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${value}T00:00:00Z`))
}

function programDetail(program) {
  const weeks = program.firstWeekNumber == null
    ? 'No weeks yet'
    : program.firstWeekNumber === program.lastWeekNumber
      ? `Week ${program.firstWeekNumber}`
      : `Weeks ${program.firstWeekNumber}–${program.lastWeekNumber}`
  return [
    weeks,
    program.sheetLinked ? null : 'no Sheet',
    program.lastPerformedOn ? `last trained ${formatDay(program.lastPerformedOn)}` : 'not trained yet',
  ].filter(Boolean).join(' · ')
}

function MenuRow({ icon: Icon, label, detail, onClick }) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{ ...rowSx, '&:hover': { borderColor: 'primary.main' }, '&:active': { transform: 'scale(0.98)' } }}
    >
      <Box sx={{ width: 36, height: 36, borderRadius: '50%', bgcolor: 'highlight.main', color: 'primary.main', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <Icon aria-hidden="true" sx={{ fontSize: 20 }} />
      </Box>
      <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700 }}>{label}</Typography>
        <Typography color="text.secondary" variant="body2">{detail}</Typography>
      </Stack>
      <ChevronRightIcon aria-hidden="true" sx={{ color: 'text.secondary', flexShrink: 0 }} />
    </ButtonBase>
  )
}

function ProgramRow({ program, onActivate, pending }) {
  return (
    <Stack
      direction="row"
      spacing={1.5}
      sx={{
        ...rowSx,
        alignItems: 'center',
        bgcolor: program.active ? 'highlight.main' : 'background.paper',
        borderColor: program.active ? 'brandAccent.main' : 'divider',
      }}
    >
      <SheetIcon
        titleAccess={program.sheetLinked ? 'Sheet linked' : 'No Sheet linked'}
        sx={{ color: program.sheetLinked ? 'primary.main' : 'text.disabled', flexShrink: 0 }}
      />
      <Stack sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{program.name}</Typography>
        <Typography color="text.secondary" variant="body2">{programDetail(program)}</Typography>
      </Stack>
      {program.active ? (
        <CheckIcon titleAccess="Active program" sx={{ color: 'primary.main', flexShrink: 0 }} />
      ) : (
        <Button
          aria-label={`Make ${program.name} active`}
          disabled={pending}
          onClick={() => onActivate(program)}
          size="small"
          sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
          variant="outlined"
        >
          Make active
        </Button>
      )}
    </Stack>
  )
}

function ProgramList({ onActivate, onNewProgram, pending, error }) {
  const programs = useTrainingPrograms()
  const active = programs.data?.filter((program) => program.active) ?? []
  const past = programs.data?.filter((program) => !program.active) ?? []

  return (
    <Stack spacing={2.25}>
      {error && <Alert severity="error">{error}</Alert>}
      {programs.isPending && (
        <Stack aria-label="Loading programs" role="status" spacing={1}>
          {[1, 2, 3].map((row) => <Skeleton key={row} height={64} variant="rounded" />)}
        </Stack>
      )}
      {programs.isError && <Alert severity="error">{programs.error.message}</Alert>}
      {active.length > 0 && (
        <Stack component="section" aria-label="Active program" spacing={1}>
          <Typography sx={sectionLabelSx}>Active</Typography>
          {active.map((program) => <ProgramRow key={program.id} program={program} />)}
        </Stack>
      )}
      {past.length > 0 && (
        <Stack component="section" aria-label="Past programs" spacing={1}>
          <Typography sx={sectionLabelSx}>Past programs</Typography>
          {past.map((program) => (
            <ProgramRow key={program.id} onActivate={onActivate} pending={pending} program={program} />
          ))}
        </Stack>
      )}
      {programs.data && programs.data.length === 0 && (
        <Typography color="text.secondary">No programs yet.</Typography>
      )}
      <Button onClick={onNewProgram} size="large" startIcon={<AddIcon />} variant="outlined">
        New program
      </Button>
      <Typography color="text.secondary" variant="caption" sx={{ textAlign: 'center' }}>
        Make active switches in one step and can be undone.
      </Typography>
    </Stack>
  )
}

/**
 * The ⋯ program sheet: program details and switching programs. "Switch program" turns the same
 * sheet into the program list rather than stacking a second sheet.
 */
export default function ProgramSheet({ open, onClose, program, initialView = 'menu' }) {
  const titleId = useId()
  const navigate = useNavigate()
  const activate = useActivateTrainingProgram()
  const [view, setView] = useState(initialView)
  const [error, setError] = useState(null)

  async function activateProgram(target) {
    setError(null)
    try {
      await activate.mutateAsync(target.id)
      onClose()
      navigate('/training')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  function go(path) {
    onClose()
    navigate(path)
  }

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
        transition: { onExited: () => { setView(initialView); setError(null) } },
      }}
    >
      <Stack sx={{ minHeight: 0, width: '100%', maxWidth: 600, mx: 'auto' }}>
        <Stack
          direction="row"
          spacing={2}
          sx={{ alignItems: 'flex-start', justifyContent: 'space-between', flexShrink: 0, px: { xs: 2.5, sm: 4 }, pt: 4, pb: 2 }}
        >
          <Stack spacing={0.5} sx={{ minWidth: 0 }}>
            {view === 'menu' ? (
              <>
                <Typography sx={sectionLabelSx}>Active program</Typography>
                <Typography id={titleId} component="h2" variant="h5" sx={{ overflowWrap: 'anywhere' }}>
                  {program?.name}
                </Typography>
              </>
            ) : (
              <>
                <Typography id={titleId} component="h2" variant="h5">Programs</Typography>
                <Typography color="text.secondary" variant="body2">Newest first. History stays with each program.</Typography>
              </>
            )}
          </Stack>
          <IconButton aria-label="Close program options" onClick={onClose}>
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
          {view === 'menu' ? (
            <Stack spacing={1}>
              <MenuRow
                detail="Name, start date, note"
                icon={EditIcon}
                label="Program details"
                onClick={() => go(`/training/program/${program.id}`)}
              />
              <MenuRow
                detail="Make another saved program active"
                icon={SwapIcon}
                label="Switch program"
                onClick={() => setView('programs')}
              />
            </Stack>
          ) : (
            <ProgramList
              error={error}
              onActivate={activateProgram}
              onNewProgram={() => go('/training/program')}
              pending={activate.isPending}
            />
          )}
        </Box>
      </Stack>
    </AnimatedBottomSheet>
  )
}
