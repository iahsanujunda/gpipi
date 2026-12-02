import { useId } from 'react'
import { Box, Button, IconButton, Paper, Stack, Typography } from '@mui/material'
import AnimatedBottomSheet from '@/components/AnimatedBottomSheet'
import { CloseIcon, SheetIcon } from '@/app/AppIcons'

/**
 * Phase 5 §4.8: finishing a workout of a Sheet-linked program can go straight to the write
 * preview. Nothing is written here; the write page still shows the destination and every cell.
 */
export default function FinishWorkoutSheet({ open, onClose, workout, onFinish, onFinishAndWrite, pending }) {
  const titleId = useId()
  const exercises = workout.groups.flatMap((group) => group.exercises)
  const setCount = exercises.reduce((total, exercise) => total + exercise.sets.length, 0)
  const sheet = workout.sheet

  return (
    <AnimatedBottomSheet
      open={open}
      onClose={onClose}
      slotProps={{ paper: { 'aria-labelledby': titleId } }}
    >
      <Stack spacing={2.25} sx={{ px: { xs: 2.5, sm: 4 }, pt: 4, pb: 'calc(28px + env(safe-area-inset-bottom))', maxWidth: 600, width: '100%', mx: 'auto' }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <Stack spacing={0.5}>
            <Typography id={titleId} component="h2" variant="h5">Finish workout</Typography>
            <Typography color="text.secondary" variant="body2">
              {exercises.length} {exercises.length === 1 ? 'movement' : 'movements'} · {setCount} {setCount === 1 ? 'set' : 'sets'} logged
            </Typography>
          </Stack>
          <IconButton aria-label="Close finish workout" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </Stack>

        <Paper variant="outlined" sx={{ p: 2, bgcolor: 'highlight.main', borderColor: 'brandAccent.main' }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
            <SheetIcon aria-hidden="true" sx={{ color: 'primary.main', mt: 0.25 }} />
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{sheet.spreadsheetTitle}</Typography>
              <Typography color="text.secondary" variant="body2">
                {sheet.sheetWeekImported
                  ? `${sheet.tabTitle} tab · Sheet Week ${workout.weekNumber} · from import`
                  : 'Choose the tab and week next'}
              </Typography>
            </Box>
          </Stack>
        </Paper>

        <Button disabled={pending} onClick={onFinishAndWrite} size="large" variant="contained">
          Finish &amp; preview Sheet write
        </Button>
        <Button disabled={pending} onClick={onFinish} size="large" variant="outlined">
          Finish only
        </Button>
        <Typography color="text.secondary" variant="caption" sx={{ textAlign: 'center' }}>
          Nothing is written until you confirm the preview.
        </Typography>
      </Stack>
    </AnimatedBottomSheet>
  )
}
