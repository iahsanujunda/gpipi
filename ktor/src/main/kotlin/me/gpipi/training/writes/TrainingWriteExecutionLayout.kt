package me.gpipi.training.writes

import me.gpipi.training.google.SheetTabGrid
import me.gpipi.training.google.columnName

internal data class ExecutionDestination(val setNumber: Int, val field: String, val column: Int)

/**
 * Where each set's execution values live in one Sheet week.
 *
 * Headed slots come from the `Reps`/`Load`/`RIR` labels in the execution region. Trainer
 * templates often stop at fewer set columns than a movement ends up needing, and members type
 * the extra set into the unlabelled columns right after the last labelled set, repeating the
 * same column pattern. [extra] is that one next set slot. It is derived only when the labelled
 * sets repeat exactly, and must still pass [extraProblem] against a live grid before use.
 */
internal class ExecutionLayout private constructor(
    val headed: List<ExecutionDestination>,
    val headedSets: Int,
    val extra: List<ExecutionDestination>?,
    val extraUnavailableReason: String?,
) {
    val extraSetNumber: Int get() = headedSets + 1

    fun extraColumnLabel(): String = extra.orEmpty().map(ExecutionDestination::column).let { columns ->
        if (columns.isEmpty()) "" else "${columnName(columns.min())}–${columnName(columns.max())}"
    }

    /**
     * Null when the extra columns are safe to write in [movementRows]; otherwise why not.
     *
     * Safe means: the columns exist in the tab, no merged range touches them in a movement row,
     * and no other row of the week range holds anything there. Values already in movement rows
     * are execution (often typed by hand) and are shown in the preview rather than refused.
     */
    fun extraProblem(grid: SheetTabGrid, startRow: Int, endRow: Int, movementRows: Set<Int>): String? {
        val destinations = extra ?: return extraUnavailableReason
        val columns = destinations.map(ExecutionDestination::column).toSet()
        val lastColumn = columns.max()
        if (lastColumn > grid.columnCount) {
            return "the tab ends at column ${columnName(grid.columnCount)}"
        }
        grid.mergedRanges.firstOrNull { range ->
            movementRows.any { it in range.startRow..range.endRow } &&
                columns.any { it in range.startColumn..range.endColumn }
        }?.let { return "${it.a1} is a merged cell" }
        grid.cells.firstOrNull { cell ->
            cell.row in startRow..endRow && cell.row !in movementRows && cell.column in columns &&
                (cell.display.isNotBlank() || cell.userEnteredValue != null)
        }?.let { return "${it.address} already holds “${it.display}”" }
        return null
    }

    companion object {
        fun from(cells: List<WriteExecutionLayoutCell>): ExecutionLayout {
            val labelled = cells.mapNotNull { cell ->
                val field = when (cell.label.trim().lowercase()) {
                    "rep", "reps", "time", "duration", "durasi" -> "REPS"
                    "load", "kg" -> "LOAD"
                    "rir" -> "RIR"
                    else -> null
                } ?: return@mapNotNull null
                field to cell.column
            }.distinct()
            val columnsByField = labelled.groupBy({ it.first }, { it.second }).mapValues { it.value.sorted() }
            val headed = columnsByField.flatMap { (field, columns) ->
                columns.mapIndexed { index, column -> ExecutionDestination(index + 1, field, column) }
            }
            val reps = columnsByField["REPS"].orEmpty()
            val sets = reps.size

            fun unavailable(reason: String) = ExecutionLayout(headed, sets, null, reason)

            if (sets < 2) return unavailable("fewer than two sets are labelled, so there is no column pattern to repeat")
            if (columnsByField.values.any { it.size != sets }) {
                return unavailable("the labelled Reps, Load, and RIR columns do not repeat evenly")
            }
            val stride = reps[1] - reps[0]
            if (reps.zipWithNext().any { (left, right) -> right - left != stride }) {
                return unavailable("the labelled sets are not evenly spaced")
            }
            val offsets = columnsByField.mapValues { (_, columns) ->
                columns.zip(reps).map { (column, repsColumn) -> column - repsColumn }.distinct()
            }
            if (offsets.values.any { it.size != 1 }) {
                return unavailable("the labelled sets do not keep the same column order")
            }
            val extra = offsets.map { (field, offset) ->
                ExecutionDestination(sets + 1, field, reps.last() + stride + offset.single())
            }
            val lastHeaded = headed.maxOf(ExecutionDestination::column)
            if (extra.any { it.column <= lastHeaded } || extra.map(ExecutionDestination::column).distinct().size != extra.size) {
                return unavailable("the labelled sets overlap, so the next set's columns cannot be placed")
            }
            return ExecutionLayout(headed, sets, extra.sortedBy(ExecutionDestination::column), null)
        }
    }
}
