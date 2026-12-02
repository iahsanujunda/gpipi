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
import kotlinx.serialization.json.Json
import me.gpipi.ai.ChatResult
import me.gpipi.ai.OpenRouterClient
import me.gpipi.support.PersistenceTest
import me.gpipi.training.TrainingReadResult
import me.gpipi.training.TrainingRepository
import me.gpipi.training.TrainingService
import me.gpipi.training.WeekOverviewRecord
import me.gpipi.training.WorkoutSheetRecord
import me.gpipi.training.google.GoogleConnectionService
import me.gpipi.training.google.GoogleTokenResponse
import me.gpipi.training.google.SheetCell
import me.gpipi.training.google.SheetDiscovery
import me.gpipi.training.google.SheetTabGrid
import me.gpipi.training.google.SheetValueUpdate
import me.gpipi.training.google.TrainingSheetGateway
import org.jetbrains.exposed.v1.jdbc.transactions.TransactionManager
import org.jetbrains.exposed.v1.jdbc.transactions.transaction

class TrainingPullServiceTest : PersistenceTest() {
    private val owner = "U-PULL"
    private val json = Json { encodeDefaults = true; explicitNulls = true }
    private val clock = Clock.fixed(Instant.parse("2026-12-02T03:00:00Z"), ZoneOffset.UTC)
    private val sheets = MutableSheetGateway()
    private val drafts = ArrayDeque<TrainingPrescriptionExtraction>()
    private val google = mockk<GoogleConnectionService>().also {
        coEvery { it.accessToken(any()) } returns GoogleTokenResponse("access-token", 3600)
    }
    private val imports = TrainingImportService(
        db = db,
        repository = TrainingImportRepository(),
        google = google,
        sheets = sheets,
        extractor = TrainingPrescriptionExtractionService(
            mockk<OpenRouterClient>().also { client ->
                coEvery { client.chat(any(), any(), any(), any()) } answers {
                    ChatResult(json.encodeToString(TrainingPrescriptionExtraction.serializer(), drafts.removeFirst()), "test-model")
                }
            },
        ),
        clock = clock,
        json = json,
    )
    private val programs = ProgramFromSheetService(db, ProgramFromSheetRepository(), google, sheets, clock)
    private val training = TrainingService(db, TrainingRepository(), clock)

    @Test
    fun `a pull uses the stored mapping, stops at review, and apply replaces the week`() = runBlocking {
        val programId = createProgramFromSheet()
        sheets.workoutTab = workoutTab(movements = listOf(RDL to "3", PALLOF to "3"))
        drafts += draft(RDL to "3", PALLOF to "3")

        val pulled = ok(imports.pull(owner, programId, PullTrainingWeekRequest(weekNumber = 5)))

        assertEquals("REVIEW", pulled.state)
        val first = ok(imports.get(owner, UUID.fromString(pulled.importId)))
        assertEquals(
            listOf("Full Body 1|WORKOUT", "Macro Check In|EXCLUDE"),
            first.tabs.map { "${it.tabTitle}|${it.decision}" },
        )
        assertEquals(listOf(5), found(training.overview(owner, null)).sheetWeekNumbers)
        reviewAndApply(first)
        assertEquals(listOf("DB romanian deadlift|3", "Pallof press|3"), activeWeekFive())
        val rdlId = prescriptionId(RDL)

        // The trainer drops Pallof press and raises the RDL sets; pulling again takes the Sheet's version.
        sheets.workoutTab = workoutTab(movements = listOf(RDL to "4"))
        drafts += draft(RDL to "4")
        val again = ok(imports.pull(owner, programId, PullTrainingWeekRequest(weekNumber = 5)))
        reviewAndApply(ok(imports.get(owner, UUID.fromString(again.importId))))

        assertEquals(listOf("DB romanian deadlift|4"), activeWeekFive())
        assertEquals(rdlId, prescriptionId(RDL))
        assertEquals("1", single("select count(*) from prescription where archived_at is not null"))
        val week = found(training.overview(owner, 5)).workouts.single()
        assertEquals("2026-12-02T03:00Z", week.pulledAt.toString())
        assertEquals(101L, week.sheetTabId)
        val detail = (training.workoutDetail(owner, 5, week.workoutId) as TrainingReadResult.Found).value
        assertEquals(WorkoutSheetRecord("Running Strength M3", "Full Body 1", sheetWeekImported = true), detail.sheet)
        // Reps and Time headers both count as labelled set columns, as they do for the writer.
        assertEquals(listOf(2), detail.groups.flatMap { it.exercises }.map { it.sheetSetSlots })
    }

    @Test
    fun `a re-pull arrives with confirmed rows decided and shows only what changed`() = runBlocking<Unit> {
        val programId = createProgramFromSheet()
        sheets.workoutTab = workoutTab(movements = listOf(RDL to "3", PALLOF to "3"))
        drafts += draft(RDL to "3", PALLOF to "3")
        reviewAndApply(ok(imports.get(owner, UUID.fromString(ok(imports.pull(owner, programId, PullTrainingWeekRequest(5))).importId))))

        // Same RDL row with more sets; Pallof's row now names Hip thrust; Pallof moves down a row.
        sheets.workoutTab = workoutTab(movements = listOf(RDL to "4", HIP_THRUST to "3", PALLOF to "3"))
        drafts += draft(RDL to "4", HIP_THRUST to "3", PALLOF to "3")
        val importId = UUID.fromString(ok(imports.pull(owner, programId, PullTrainingWeekRequest(5))).importId)
        val review = ok(imports.get(owner, importId)).tabs.single { it.decision == "WORKOUT" }

        assertEquals(true, review.previouslyPulled)
        assertEquals(listOf(PALLOF), review.removed.map { it.exerciseName })
        val (rdl, hip, pallof) = review.groups.single().prescriptions
        assertEquals("MATCH|REPS|SAME_ROW|CHANGED", "${rdl.decision}|${rdl.executionType}|${rdl.known?.source}|${rdl.change}")
        assertEquals(listOf(FieldChangeResponse("sets", "3", "4")), rdl.changedFields)
        assertEquals("null|null|NEW", "${hip.decision}|${hip.known}|${hip.change}")
        assertEquals("null|NAME|REPS|NEW", "${pallof.decision}|${pallof.known?.source}|${pallof.known?.executionType}|${pallof.change}")

        // Undecided movements save as undecided; Apply still refuses them.
        val partial = SaveTrainingReviewRequest(
            listOf(
                ReviewedWorkoutDraft(
                    importWeekId = checkNotNull(review.importWeekId),
                    groups = review.groups.map { group ->
                        ReviewedTrainingGroup(
                            label = group.label,
                            labelAddress = group.labelAddress,
                            kind = group.kind,
                            prescriptions = group.prescriptions.map { movement ->
                                ReviewedTrainingPrescription(
                                    movement = movement.movement,
                                    movementAddress = movement.movementAddress,
                                    sets = movement.sets,
                                    sourceCells = movement.sourceCells,
                                    decision = movement.decision,
                                    exerciseId = movement.exerciseId,
                                    executionType = movement.executionType,
                                )
                            },
                        )
                    },
                ),
            ),
        )
        ok(imports.saveReview(owner, importId, partial))
        assertEquals("Review every movement in Full Body 1.", invalid(imports.apply(owner, importId)))
    }

    @Test
    fun `an undecided workout tab stops the pull for the member, while a scoped pull ignores it`() = runBlocking {
        val programId = createProgramFromSheet()
        sheets.extraTabs = listOf(workoutTab(id = 103, title = "Mobility", movements = listOf(PALLOF to "2")))

        val stopped = ok(imports.pull(owner, programId, PullTrainingWeekRequest(weekNumber = 5)))

        assertEquals("NEEDS_MAPPING", stopped.state)
        assertEquals("Confirm Mobility for Week 5.", stopped.detail)

        drafts += draft(RDL to "3")
        val scoped = ok(imports.pull(owner, programId, PullTrainingWeekRequest(weekNumber = 5, googleSheetId = 101)))
        assertEquals("REVIEW", scoped.state)
        assertEquals(
            listOf("Full Body 1|WORKOUT", "Macro Check In|EXCLUDE", "Mobility|EXCLUDE"),
            ok(imports.get(owner, UUID.fromString(scoped.importId))).tabs.map { "${it.tabTitle}|${it.decision}" },
        )
    }

    @Test
    fun `pulls refuse missing weeks, inactive programs, unlinked programs, and other members`() = runBlocking<Unit> {
        val programId = createProgramFromSheet()

        assertEquals(
            "Week 6 is no longer in the linked Sheet.",
            invalid(imports.pull(owner, programId, PullTrainingWeekRequest(weekNumber = 6))),
        )
        assertIs<TrainingImportResult.NotFound>(imports.pull("U-OTHER", programId, PullTrainingWeekRequest(5)))

        val manual = UUID.randomUUID()
        transaction(db) { exec("insert into program (id, owner_user_id, name, active) values ('$manual', '$owner', 'By hand', false)") }
        assertEquals(
            "This program has no linked Sheet to pull from.",
            invalid(imports.pull(owner, manual, PullTrainingWeekRequest(5))),
        )
        transaction(db) {
            exec("update program set active = false where id = '$programId'")
            exec("update program set active = true where id = '$manual'")
        }
        assertIs<TrainingImportResult.Conflict>(imports.pull(owner, programId, PullTrainingWeekRequest(5)))
    }

    private suspend fun createProgramFromSheet(): UUID {
        val created = ok(
            programs.create(
                owner,
                SPREADSHEET,
                CreateProgramFromSheetRequest(
                    selectionToken = "resolved-by-route",
                    name = "Running Strength M3",
                    tabs = listOf(
                        ProgramSheetTabDecision(101, include = true, workoutName = "Full Body 1"),
                        ProgramSheetTabDecision(102, include = false),
                    ),
                ),
            ),
        )
        return UUID.fromString(created.id)
    }

    private suspend fun reviewAndApply(import: TrainingImportResponse) {
        val workout = import.tabs.single { it.decision == "WORKOUT" }
        val review = SaveTrainingReviewRequest(
            listOf(
                ReviewedWorkoutDraft(
                    importWeekId = checkNotNull(workout.importWeekId),
                    groups = workout.groups.map { group ->
                        ReviewedTrainingGroup(
                            label = group.label,
                            labelAddress = group.labelAddress,
                            kind = group.kind,
                            prescriptions = group.prescriptions.map { movement ->
                                ReviewedTrainingPrescription(
                                    movement = movement.movement,
                                    movementAddress = movement.movementAddress,
                                    sets = movement.sets,
                                    reps = movement.reps,
                                    sourceCells = movement.sourceCells,
                                    decision = "CREATE",
                                    newExerciseName = movement.movement,
                                    executionType = "REPS",
                                )
                            },
                        )
                    },
                ),
            ),
        )
        ok(imports.saveReview(owner, UUID.fromString(import.id), review))
        assertEquals(5, ok(imports.apply(owner, UUID.fromString(import.id))))
    }

    private fun activeWeekFive(): List<String> = strings(
        """
        select e.name || '|' || pr.sets
        from prescription pr
        join exercise e on e.id = pr.exercise_id
        join workout_group wg on wg.id = pr.group_id
        join workout_week ww on ww.id = wg.week_id and ww.week_number = 5
        where pr.archived_at is null
        order by wg.position, pr.position
        """,
    )

    private fun prescriptionId(name: String): String = single(
        "select pr.id::text from prescription pr join exercise e on e.id = pr.exercise_id where e.name = '$name'",
    )

    private fun strings(sql: String): List<String> = transaction(db) {
        checkNotNull(TransactionManager.current().exec(sql.trimIndent()) { rs ->
            buildList { while (rs.next()) add(rs.getString(1)) }
        })
    }

    private fun single(sql: String): String = strings(sql).single()

    private fun <T> ok(result: TrainingImportResult<T>): T = assertIs<TrainingImportResult.Ok<T>>(result).value

    private fun invalid(result: TrainingImportResult<*>): String = assertIs<TrainingImportResult.Invalid>(result).message

    @Suppress("UNCHECKED_CAST")
    private fun found(result: TrainingReadResult<WeekOverviewRecord>): WeekOverviewRecord =
        (result as TrainingReadResult.Found<WeekOverviewRecord>).value

    private fun draft(vararg movements: Pair<String, String>) = TrainingPrescriptionExtraction(
        listOf(
            ExtractedTrainingGroup(
                label = "STRAIGHT SET",
                labelAddress = "A73",
                kind = "STRAIGHT_SET",
                prescriptions = movements.mapIndexed { index, (name, sets) ->
                    val row = 74 + index
                    ExtractedTrainingPrescription(
                        movement = name,
                        movementAddress = "A$row",
                        executionTypeProposal = "REPS",
                        sets = sets,
                        sourceCells = ExtractedSourceCells(movement = "A$row", sets = "C$row"),
                    )
                },
            ),
        ),
    )

    private class MutableSheetGateway : TrainingSheetGateway {
        var workoutTab: SheetTabGrid = workoutTab(movements = listOf(RDL to "3"))
        var extraTabs: List<SheetTabGrid> = emptyList()
        private val macroTab = SheetTabGrid(
            102, "Macro Check In", 2, 100, 20,
            listOf(SheetCell(72, 1, "A72", "Week 5"), SheetCell(73, 1, "A73", "Body weight")),
        )

        override suspend fun discover(accessToken: String, spreadsheetId: String) =
            SheetDiscovery("Running Strength M3", listOf(workoutTab, macroTab) + extraTabs)

        override suspend fun readSelectedRange(
            accessToken: String,
            spreadsheetId: String,
            sheetId: Long,
            tabTitle: String,
            startRow: Int,
            endRow: Int,
            executionBoundaryColumn: Int,
        ) = (listOf(workoutTab, macroTab) + extraTabs).single { it.sheetId == sheetId }

        override suspend fun batchUpdateValues(
            accessToken: String,
            spreadsheetId: String,
            sheetId: Long,
            updates: List<SheetValueUpdate>,
        ) = error("Pulling never writes to the Sheet.")
    }

    private companion object {
        const val SPREADSHEET = "spreadsheet-running-strength-m3"
        const val RDL = "DB romanian deadlift"
        const val PALLOF = "Pallof press"
        const val HIP_THRUST = "Hip thrust"

        fun workoutTab(id: Long = 101, title: String = "Full Body 1", movements: List<Pair<String, String>>) = SheetTabGrid(
            sheetId = id,
            title = title,
            position = if (id == 101L) 1 else 3,
            rowCount = 100,
            columnCount = 20,
            cells = listOf(
                SheetCell(72, 1, "A72", "Week 5"),
                SheetCell(73, 1, "A73", "STRAIGHT SET"),
                SheetCell(72, 11, "K72", "Eksekusi Week 5"),
                SheetCell(73, 11, "K73", "Reps"),
                SheetCell(73, 14, "N73", "Time"),
            ) + movements.flatMapIndexed { index, (name, sets) ->
                val row = 74 + index
                listOf(SheetCell(row, 1, "A$row", name), SheetCell(row, 3, "C$row", sets))
            },
        )
    }
}
