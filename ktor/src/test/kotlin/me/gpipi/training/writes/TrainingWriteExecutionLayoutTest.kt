package me.gpipi.training.writes

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import me.gpipi.training.google.SheetCell
import me.gpipi.training.google.SheetMergedRange
import me.gpipi.training.google.SheetTabGrid
import me.gpipi.training.google.SheetValue

class TrainingWriteExecutionLayoutTest {
    @Test
    fun `next set repeats the labelled column pattern after the last labelled set`() {
        val layout = ExecutionLayout.from(headers("K" to "Reps", "L" to "Load", "M" to "RIR", "N" to "Reps", "O" to "Load", "P" to "RIR"))

        assertEquals(2, layout.headedSets)
        assertEquals(
            listOf(
                ExecutionDestination(3, "REPS", 17),
                ExecutionDestination(3, "LOAD", 18),
                ExecutionDestination(3, "RIR", 19),
            ),
            layout.extra,
        )
        assertEquals("Q–S", layout.extraColumnLabel())
    }

    @Test
    fun `next set keeps a non-reps-first order and spacer columns`() {
        val layout = ExecutionLayout.from(headers("K" to "Load", "L" to "Reps", "N" to "Load", "O" to "Reps"))

        assertEquals(listOf(ExecutionDestination(3, "LOAD", 17), ExecutionDestination(3, "REPS", 18)), layout.extra)
    }

    @Test
    fun `no next set without a reliable repeating pattern`() {
        val cases = mapOf(
            "one labelled set" to headers("K" to "Reps", "L" to "Load", "M" to "RIR"),
            "uneven fields" to headers("K" to "Reps", "L" to "Load", "M" to "RIR", "N" to "Reps", "O" to "Load"),
            "uneven spacing" to headers("K" to "Reps", "L" to "Load", "M" to "Reps", "N" to "Load", "P" to "Reps", "Q" to "Load"),
            "changed order" to headers("K" to "Reps", "L" to "Load", "M" to "Load", "N" to "Reps"),
        )

        cases.forEach { (name, cells) ->
            val layout = ExecutionLayout.from(cells)
            assertNull(layout.extra, name)
            assertEquals(layout.extraUnavailableReason, layout.extraProblem(grid(), 10, 20, setOf(14)), name)
        }
    }

    @Test
    fun `next set columns must exist, be unmerged, and be empty outside movement rows`() {
        val layout = ExecutionLayout.from(headers("K" to "Reps", "L" to "Load", "M" to "RIR", "N" to "Reps", "O" to "Load", "P" to "RIR"))

        assertNull(layout.extraProblem(grid(cell("Q14", "12")), 10, 20, setOf(14)))
        assertEquals("the tab ends at column R", layout.extraProblem(grid(columnCount = 18), 10, 20, setOf(14)))
        assertEquals(
            "Q14:R14 is a merged cell",
            layout.extraProblem(grid(merged = SheetMergedRange(14, 14, 17, 18, "Q14:R14")), 10, 20, setOf(14)),
        )
        assertNull(
            layout.extraProblem(grid(merged = SheetMergedRange(10, 10, 11, 19, "K10:S10")), 10, 20, setOf(14)),
        )
        assertEquals(
            "S11 already holds “Catatan”",
            layout.extraProblem(grid(cell("S11", "Catatan")), 10, 20, setOf(14)),
        )
        assertNull(layout.extraProblem(grid(cell("S25", "Catatan")), 10, 20, setOf(14)))
    }

    private fun headers(vararg labels: Pair<String, String>) = labels.map { (column, label) ->
        val index = columnIndex(column)
        WriteExecutionLayoutCell("${column}11", 11, index, label)
    }

    private fun cell(address: String, display: String): SheetCell {
        val column = address.takeWhile(Char::isLetter)
        return SheetCell(address.drop(column.length).toInt(), columnIndex(column), address, display, SheetValue("STRING", display))
    }

    private fun grid(vararg cells: SheetCell, columnCount: Int = 26, merged: SheetMergedRange? = null) = SheetTabGrid(
        sheetId = 101,
        title = "Full Body WO 1",
        position = 1,
        rowCount = 40,
        columnCount = columnCount,
        cells = cells.toList(),
        mergedRanges = listOfNotNull(merged),
    )

    private fun columnIndex(column: String) = column.fold(0) { total, char -> total * 26 + (char - 'A' + 1) }
}
