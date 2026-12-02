package me.gpipi.training.imports

import io.mockk.coEvery
import io.mockk.mockk
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlinx.coroutines.runBlocking
import me.gpipi.support.PersistenceTest
import me.gpipi.training.google.GoogleConnectionService
import me.gpipi.training.google.GoogleTokenResponse
import me.gpipi.training.google.SheetCell
import me.gpipi.training.google.SheetDiscovery
import me.gpipi.training.google.SheetTabGrid
import me.gpipi.training.google.SheetValue
import me.gpipi.training.google.SheetValueUpdate
import me.gpipi.training.google.TrainingSheetGateway
import org.jetbrains.exposed.v1.jdbc.transactions.TransactionManager
import org.jetbrains.exposed.v1.jdbc.transactions.transaction

class ProgramFromSheetServiceTest : PersistenceTest() {
    private val owner = "U-PROGRAM-SHEET"
    private val sheets = FakeProgramSheetGateway()
    private val service = ProgramFromSheetService(
        db = db,
        repository = ProgramFromSheetRepository(),
        google = mockk<GoogleConnectionService>().also {
            coEvery { it.accessToken(any()) } returns GoogleTokenResponse("access-token", 3600)
        },
        sheets = sheets,
        clock = Clock.fixed(Instant.parse("2026-12-02T03:00:00Z"), ZoneOffset.UTC),
    )

    @Test
    fun `the preview proposes workout tabs from week labels and execution headers and stores nothing`() = runBlocking {
        val preview = ok(service.preview(owner, M3))

        assertEquals("Running Strength M3", preview.proposedName)
        assertEquals(listOf(1, 2, 3, 4), preview.weekNumbers)
        assertEquals(
            listOf(
                Proposal("Full Body 1", hasWeeks = true, include = true, workout = "Full Body 1", carried = false),
                Proposal("Full Body 2", hasWeeks = true, include = true, workout = "Full Body 2", carried = false),
                Proposal("Macro Check In", hasWeeks = true, include = false, workout = "Macro Check In", carried = false),
                Proposal("Warming Up", hasWeeks = false, include = false, workout = "Warming Up", carried = false),
            ),
            preview.tabs.map { Proposal(it.title, it.hasWeeks, it.proposedInclude, it.proposedWorkoutName, it.carriedOver) },
        )
        assertEquals(0, count("select count(*) from program"))
    }

    @Test
    fun `creating links the Sheet, maps every tab, creates named workouts, and nothing else`() = runBlocking {
        val previous = UUID.randomUUID()
        transaction(db) {
            exec("insert into program (id, owner_user_id, name) values ('$previous', '$owner', 'Running Strength M2')")
        }

        val created = ok(service.create(owner, M3, request(fullBody2 = "Lower Body")))

        val programId = UUID.fromString(created.id)
        assertEquals(
            listOf(programId),
            ids("select id from program where owner_user_id = '$owner' and active"),
        )
        assertEquals(
            "Running Strength M3|{1,2,3,4}|2026-12-02 03:00:00+00",
            single(
                """
                select p.name || '|' || sl.sheet_week_numbers::text || '|' || (sl.sheet_weeks_read_at at time zone 'UTC')::text || '+00'
                from sheet_link sl join program p on p.id = sl.program_id
                where sl.program_id = '$programId' and sl.spreadsheet_id = '$M3' and sl.replaced_at is null
                """,
            ),
        )
        assertEquals(
            listOf("Full Body 1|WORKOUT|Full Body 1|1", "Full Body 2|WORKOUT|Lower Body|2", "Macro Check In|EXCLUDE||", "Warming Up|EXCLUDE||"),
            strings(
                """
                select stl.tab_title || '|' || stl.decision || '|' || coalesce(w.name, '') || '|' || coalesce(w.position::text, '')
                from sheet_tab_link stl
                join sheet_link sl on sl.id = stl.sheet_link_id
                left join workout w on w.id = stl.workout_id
                where sl.program_id = '$programId'
                order by stl.tab_title
                """,
            ),
        )
        assertEquals(0, count("select count(*) from workout_week ww join workout w on w.id = ww.workout_id where w.program_id = '$programId'"))
        assertEquals(0, count("select count(*) from exercise where owner_user_id = '$owner'"))
    }

    @Test
    fun `next month's preview carries tab decisions over by title from the active program`() = runBlocking {
        ok(service.create(owner, M3, request(fullBody2 = "Lower Body")))

        val next = ok(service.preview(owner, M4))

        assertEquals(
            listOf(
                Proposal("full body 1", hasWeeks = true, include = true, workout = "Full Body 1", carried = true),
                Proposal("Full Body 2", hasWeeks = true, include = true, workout = "Lower Body", carried = true),
                Proposal("Macro Check In", hasWeeks = true, include = false, workout = "Macro Check In", carried = true),
                Proposal("Mobility", hasWeeks = true, include = true, workout = "Mobility", carried = false),
            ),
            next.tabs.map { Proposal(it.title, it.hasWeeks, it.proposedInclude, it.proposedWorkoutName, it.carriedOver) },
        )
    }

    @Test
    fun `create refuses incomplete or ambiguous decisions without writing`() = runBlocking {
        val missingTab = request().copy(tabs = request().tabs.drop(1))
        assertEquals("The Sheet's tabs changed. Choose the Sheet again.", invalid(service.create(owner, M3, missingTab)))
        val duplicate = request(fullBody2 = " full body 1 ")
        assertEquals("Give every included workout a different name.", invalid(service.create(owner, M3, duplicate)))
        val none = request().copy(tabs = request().tabs.map { it.copy(include = false) })
        assertEquals("Include at least one workout tab.", invalid(service.create(owner, M3, none)))
        assertEquals("Name the program.", invalid(service.create(owner, M3, request().copy(name = "  "))))
        assertEquals(
            "No visible Week or Minggu labels were found in the selected Sheet.",
            invalid(service.preview(owner, NO_WEEKS)),
        )
        assertEquals(0, count("select count(*) from program"))
    }

    private data class Proposal(val title: String, val hasWeeks: Boolean, val include: Boolean, val workout: String, val carried: Boolean)

    private fun request(fullBody2: String = "Full Body 2") = CreateProgramFromSheetRequest(
        selectionToken = "resolved-by-route",
        name = "Running Strength M3",
        tabs = listOf(
            ProgramSheetTabDecision(101, include = true, workoutName = "Full Body 1"),
            ProgramSheetTabDecision(102, include = true, workoutName = fullBody2),
            ProgramSheetTabDecision(103, include = false),
            ProgramSheetTabDecision(104, include = false),
        ),
    )

    private fun <T> ok(result: TrainingImportResult<T>): T = assertIs<TrainingImportResult.Ok<T>>(result).value

    private fun invalid(result: TrainingImportResult<*>): String = assertIs<TrainingImportResult.Invalid>(result).message

    private fun strings(sql: String): List<String> = transaction(db) {
        checkNotNull(TransactionManager.current().exec(sql.trimIndent()) { rs ->
            buildList { while (rs.next()) add(rs.getString(1)) }
        })
    }

    private fun single(sql: String): String = strings(sql).single()

    private fun count(sql: String): Int = single(sql).toInt()

    private fun ids(sql: String): List<UUID> = strings(sql).map(UUID::fromString)

    private companion object {
        const val M3 = "sheet-running-strength-m3"
        const val M4 = "sheet-running-strength-m4"
        const val NO_WEEKS = "sheet-without-week-labels"
    }
}

private class FakeProgramSheetGateway : TrainingSheetGateway {
    override suspend fun discover(accessToken: String, spreadsheetId: String): SheetDiscovery = when (spreadsheetId) {
        "sheet-running-strength-m3" -> SheetDiscovery(
            "Running Strength M3",
            listOf(
                workoutTab(101, "Full Body 1", 1),
                workoutTab(102, "Full Body 2", 2),
                tab(103, "Macro Check In", 3, cell("A2", "Week 1"), cell("B2", "Body weight")),
                tab(104, "Warming Up", 4, cell("A1", "Cat-cow")),
            ),
        )
        "sheet-running-strength-m4" -> SheetDiscovery(
            "Running Strength M4",
            listOf(
                workoutTab(201, "full body 1", 1),
                workoutTab(202, "Full Body 2", 2),
                tab(203, "Macro Check In", 3, cell("A2", "Week 1")),
                workoutTab(204, "Mobility", 4),
            ),
        )
        else -> SheetDiscovery("No weeks", listOf(tab(301, "Notes", 1, cell("A1", "Hello"))))
    }

    override suspend fun readSelectedRange(
        accessToken: String,
        spreadsheetId: String,
        sheetId: Long,
        tabTitle: String,
        startRow: Int,
        endRow: Int,
        executionBoundaryColumn: Int,
    ): SheetTabGrid = error("Program creation must not read week ranges.")

    override suspend fun batchUpdateValues(
        accessToken: String,
        spreadsheetId: String,
        sheetId: Long,
        updates: List<SheetValueUpdate>,
    ) = error("Program creation must not write.")

    private fun workoutTab(id: Long, title: String, position: Int) = tab(
        id, title, position,
        *(1..4).flatMap { week ->
            val row = 10 * week
            listOf(cell("A$row", "Week $week"), cell("K$row", "Eksekusi"), cell("B${row + 2}", "Romanian Deadlift"))
        }.toTypedArray(),
    )

    private fun tab(id: Long, title: String, position: Int, vararg cells: SheetCell) =
        SheetTabGrid(id, title, position, rowCount = 60, columnCount = 20, cells = cells.toList())

    private fun cell(address: String, text: String): SheetCell {
        val column = address.takeWhile(Char::isLetter).fold(0) { total, char -> total * 26 + (char - 'A' + 1) }
        return SheetCell(address.dropWhile(Char::isLetter).toInt(), column, address, text, SheetValue("STRING", text))
    }
}
