package me.gpipi.training.imports

import java.time.Clock
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import kotlinx.serialization.Serializable
import me.gpipi.config.dbQuery
import me.gpipi.generated.db.base.public1.Program
import me.gpipi.generated.db.base.public1.SheetLink
import me.gpipi.generated.db.base.public1.SheetTabLink
import me.gpipi.generated.db.base.public1.Workout
import me.gpipi.training.google.GoogleConnectionService
import me.gpipi.training.google.GoogleIntegrationException
import me.gpipi.training.google.SheetDiscovery
import me.gpipi.training.google.TrainingSheetGateway
import me.gpipi.training.google.hasExecutionHeader
import me.gpipi.training.google.weekLabels
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.jdbc.Database
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.update

// Phase 5 §4.2: a program can start from its trainer Sheet. Creating one links the Sheet, records
// which tabs are workouts and which week numbers the Sheet carries, and creates the named workouts.
// It reads no prescription content and creates no week, group, prescription, or exercise.

@Serializable
data class ProgramSheetPreviewRequest(val selectionToken: String)

@Serializable
data class ProgramSheetTabProposalResponse(
    val googleSheetId: Long,
    val title: String,
    val hasWeeks: Boolean,
    val proposedInclude: Boolean,
    val proposedWorkoutName: String,
    val carriedOver: Boolean,
)

@Serializable
data class ProgramSheetPreviewResponse(
    val spreadsheetTitle: String,
    val proposedName: String,
    val weekNumbers: List<Int>,
    val tabs: List<ProgramSheetTabProposalResponse>,
)

@Serializable
data class ProgramSheetTabDecision(
    val googleSheetId: Long,
    val include: Boolean,
    val workoutName: String? = null,
)

@Serializable
data class CreateProgramFromSheetRequest(
    val selectionToken: String,
    val name: String,
    val tabs: List<ProgramSheetTabDecision>,
)

@Serializable
data class CreatedProgramFromSheetResponse(val id: String)

/** A previous program's decision for a tab, keyed for carry-over by trimmed, case-insensitive title. */
data class CarriedTabDecision(val include: Boolean, val workoutName: String?)

data class ProgramSheetTab(
    val googleSheetId: Long,
    val title: String,
    val include: Boolean,
    val workoutName: String?,
)

private fun titleKey(title: String) = title.trim().lowercase()

private class UnusableSheetException(message: String) : Exception(message)

class ProgramFromSheetRepository {
    /** Tab decisions of the active program's current Sheet, for proposing the same mapping next month. */
    fun activeProgramTabDecisions(ownerUserId: String): Map<String, CarriedTabDecision> =
        SheetTabLink
            .join(SheetLink, JoinType.INNER, SheetTabLink.sheetLinkId, SheetLink.id)
            .join(Program, JoinType.INNER, SheetLink.programId, Program.id)
            .join(Workout, JoinType.LEFT, SheetTabLink.workoutId, Workout.id)
            .select(SheetTabLink.tabTitle, SheetTabLink.decision, Workout.name)
            .where {
                (Program.ownerUserId eq ownerUserId) and (Program.active eq true) and SheetLink.replacedAt.isNull()
            }
            .associate { row ->
                titleKey(row[SheetTabLink.tabTitle]) to CarriedTabDecision(
                    include = row[SheetTabLink.decision] == "WORKOUT",
                    workoutName = row.getOrNull(Workout.name),
                )
            }

    fun create(
        ownerUserId: String,
        name: String,
        spreadsheetId: String,
        spreadsheetTitle: String,
        weekNumbers: List<Int>,
        tabs: List<ProgramSheetTab>,
        now: OffsetDateTime,
    ): UUID {
        Program.update({ (Program.ownerUserId eq ownerUserId) and (Program.active eq true) }) {
            it[Program.active] = false
            it[Program.updatedAt] = now
        }
        val programId = UUID.randomUUID()
        Program.insert {
            it[Program.id] = programId
            it[Program.ownerUserId] = ownerUserId
            it[Program.name] = name
            it[Program.createdAt] = now
            it[Program.updatedAt] = now
        }
        val sheetLinkId = UUID.randomUUID()
        SheetLink.insert {
            it[SheetLink.id] = sheetLinkId
            it[SheetLink.programId] = programId
            it[SheetLink.spreadsheetId] = spreadsheetId
            it[SheetLink.spreadsheetTitle] = spreadsheetTitle
            it[SheetLink.connectedByUserId] = ownerUserId
            it[SheetLink.sheetWeekNumbers] = weekNumbers
            it[SheetLink.sheetWeeksReadAt] = now
            it[SheetLink.createdAt] = now
            it[SheetLink.updatedAt] = now
        }
        var position = 0
        tabs.forEach { tab ->
            val workoutId = if (tab.include) {
                UUID.randomUUID().also { id ->
                    position += 1
                    Workout.insert {
                        it[Workout.id] = id
                        it[Workout.programId] = programId
                        it[Workout.name] = checkNotNull(tab.workoutName)
                        it[Workout.position] = position
                    }
                }
            } else {
                null
            }
            SheetTabLink.insert {
                it[SheetTabLink.sheetLinkId] = sheetLinkId
                it[SheetTabLink.googleSheetId] = tab.googleSheetId
                it[SheetTabLink.tabTitle] = tab.title
                it[SheetTabLink.decision] = if (tab.include) "WORKOUT" else "EXCLUDE"
                it[SheetTabLink.workoutId] = workoutId
            }
        }
        return programId
    }
}

class ProgramFromSheetService(
    private val db: Database,
    private val repository: ProgramFromSheetRepository,
    private val google: GoogleConnectionService,
    private val sheets: TrainingSheetGateway,
    private val clock: Clock = Clock.systemUTC(),
) {
    /** One member-triggered read of the chosen Sheet. Nothing is stored. */
    suspend fun preview(ownerUserId: String, spreadsheetId: String): TrainingImportResult<ProgramSheetPreviewResponse> {
        val discovery = try {
            discover(ownerUserId, spreadsheetId)
        } catch (ex: UnusableSheetException) {
            return TrainingImportResult.Invalid(ex.message.orEmpty())
        }
        val carried = dbQuery(db) { repository.activeProgramTabDecisions(ownerUserId) }
        return TrainingImportResult.Ok(
            ProgramSheetPreviewResponse(
                spreadsheetTitle = discovery.spreadsheetTitle,
                proposedName = discovery.spreadsheetTitle.trim(),
                weekNumbers = discovery.weekNumbers,
                tabs = discovery.tabs.sortedBy { it.position }.map { tab ->
                    val previous = carried[titleKey(tab.title)]
                    val hasWeeks = tab.weekLabels().isNotEmpty()
                    ProgramSheetTabProposalResponse(
                        googleSheetId = tab.sheetId,
                        title = tab.title,
                        hasWeeks = hasWeeks,
                        proposedInclude = previous?.include ?: (hasWeeks && tab.hasExecutionHeader()),
                        proposedWorkoutName = previous?.workoutName ?: tab.title.trim(),
                        carriedOver = previous != null,
                    )
                },
            ),
        )
    }

    /** Re-reads the Sheet so every decision is checked against its current tabs, then creates in one transaction. */
    suspend fun create(
        ownerUserId: String,
        spreadsheetId: String,
        request: CreateProgramFromSheetRequest,
    ): TrainingImportResult<CreatedProgramFromSheetResponse> {
        val name = request.name.trim()
        if (name.isEmpty()) return TrainingImportResult.Invalid("Name the program.")
        val discovery = try {
            discover(ownerUserId, spreadsheetId)
        } catch (ex: UnusableSheetException) {
            return TrainingImportResult.Invalid(ex.message.orEmpty())
        }
        val sheetTabs = discovery.tabs.sortedBy { it.position }
        val decisions = request.tabs.associateBy(ProgramSheetTabDecision::googleSheetId)
        if (decisions.size != request.tabs.size || decisions.keys != sheetTabs.map { it.sheetId }.toSet()) {
            return TrainingImportResult.Invalid("The Sheet's tabs changed. Choose the Sheet again.")
        }
        val tabs = sheetTabs.map { tab ->
            val decision = decisions.getValue(tab.sheetId)
            ProgramSheetTab(
                googleSheetId = tab.sheetId,
                title = tab.title,
                include = decision.include,
                workoutName = decision.workoutName?.trim()?.takeIf { decision.include },
            )
        }
        val included = tabs.filter(ProgramSheetTab::include)
        if (included.isEmpty()) return TrainingImportResult.Invalid("Include at least one workout tab.")
        val workoutNames = included.map { it.workoutName.orEmpty().lowercase() }
        if (workoutNames.any(String::isEmpty)) return TrainingImportResult.Invalid("Name every included workout.")
        if (workoutNames.toSet().size != workoutNames.size) {
            return TrainingImportResult.Invalid("Give every included workout a different name.")
        }
        val programId = dbQuery(db) {
            repository.create(
                ownerUserId = ownerUserId,
                name = name,
                spreadsheetId = spreadsheetId,
                spreadsheetTitle = discovery.spreadsheetTitle,
                weekNumbers = discovery.weekNumbers,
                tabs = tabs,
                now = now(),
            )
        }
        return TrainingImportResult.Ok(CreatedProgramFromSheetResponse(programId.toString()))
    }

    private suspend fun discover(ownerUserId: String, spreadsheetId: String): SheetDiscovery {
        if (!spreadsheetId.matches(Regex("[A-Za-z0-9_-]{10,200}"))) throw UnusableSheetException("Choose a valid Google Sheet.")
        val discovery = try {
            sheets.discover(google.accessToken(ownerUserId).accessToken, spreadsheetId)
        } catch (ex: GoogleIntegrationException) {
            throw UnusableSheetException(ex.message ?: "The selected Google Sheet could not be read.")
        }
        if (discovery.tabs.isEmpty()) throw UnusableSheetException("The selected spreadsheet has no tabs.")
        if (discovery.weekNumbers.isEmpty()) {
            throw UnusableSheetException("No visible Week or Minggu labels were found in the selected Sheet.")
        }
        return discovery
    }

    private fun now(): OffsetDateTime = OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC)
}
