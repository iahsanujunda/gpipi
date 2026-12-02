package me.gpipi.training.imports

import java.time.OffsetDateTime
import java.util.UUID
import kotlinx.serialization.Serializable

data class TrainingImportHeader(
    val id: UUID,
    val ownerUserId: String,
    val programId: UUID?,
    val programName: String,
    val spreadsheetId: String,
    val spreadsheetTitle: String,
    val selectedWeekNumber: Int?,
    val state: String,
    val errorDetail: String?,
    val createdAt: OffsetDateTime,
)

data class TrainingImportTabRecord(
    val id: UUID,
    val importId: UUID,
    val googleSheetId: Long,
    val tabTitle: String,
    val decision: String?,
    val targetWorkoutId: UUID?,
    val newWorkoutName: String?,
    val position: Int,
)

data class TrainingImportWeekRecord(
    val id: UUID,
    val importTabId: UUID,
    val weekNumber: Int,
    val startRow: Int,
    val endRow: Int,
    val executionBoundaryColumn: Int,
    val executionHeaderAddress: String,
    val executionHeaderValue: String,
    val decision: String?,
    val extractedDraft: String?,
    val extractionContractVersion: String?,
    val extractionModel: String?,
    val sourceSnapshot: String?,
    val sourceHash: String?,
)

data class TrainingImportMatchRecord(
    val importWeekId: UUID,
    val sourceMovementKey: String,
    val sourceText: String,
    val decision: String?,
    val exerciseId: UUID?,
    val newExerciseName: String?,
    val executionType: String?,
    val rememberAsAlias: Boolean,
)

data class WorkoutOption(val id: UUID, val name: String)
data class LinkedTrainingSheet(val spreadsheetId: String, val spreadsheetTitle: String)

@Serializable
data class StartTrainingImportRequest(val selectionToken: String)

@Serializable
data class ChooseTrainingWeekRequest(val weekNumber: Int)

@Serializable
data class SaveTrainingMappingRequest(val tabs: List<TrainingTabMappingRequest>)

@Serializable
data class TrainingTabMappingRequest(
    val googleSheetId: Long,
    val decision: String,
    val targetWorkoutId: String? = null,
    val newWorkoutName: String? = null,
    val startRow: Int? = null,
    val endRow: Int? = null,
    val executionBoundaryColumn: Int? = null,
    val executionHeaderAddress: String? = null,
    val executionHeaderValue: String? = null,
)

@Serializable
data class SaveTrainingReviewRequest(val workouts: List<ReviewedWorkoutDraft>)

@Serializable
data class ReviewedWorkoutDraft(
    val importWeekId: String,
    val groups: List<ReviewedTrainingGroup>,
)

@Serializable
data class ReviewedTrainingGroup(
    val label: String,
    val labelAddress: String,
    val kind: String,
    val prescriptions: List<ReviewedTrainingPrescription>,
)

@Serializable
data class ReviewedTrainingPrescription(
    val movement: String,
    val movementAddress: String,
    val demoUrl: String? = null,
    val sets: String? = null,
    val rest: String? = null,
    val reps: String? = null,
    val load: String? = null,
    val rir: String? = null,
    val tempo: String? = null,
    val note: String? = null,
    val sourceCells: ExtractedSourceCells,
    /** Null while the member has not decided yet; review saves as decisions are made. */
    val decision: String? = null,
    val exerciseId: String? = null,
    val newExerciseName: String? = null,
    val executionType: String? = null,
    val rememberAsAlias: Boolean = true,
)

@Serializable
data class GoogleConnectionStatusResponse(
    val configured: Boolean,
    val connected: Boolean,
    val requiresReconnect: Boolean = false,
    val connectedAt: String? = null,
    val missingConfiguration: List<String> = emptyList(),
)

@Serializable data class GoogleConnectResponse(val authorizationUrl: String)

@Serializable
data class GoogleSheetOptionResponse(
    val selectionToken: String,
    val name: String,
    val modifiedAt: String,
)

@Serializable
data class GoogleSheetListResponse(
    val sheets: List<GoogleSheetOptionResponse>,
    val nextPageToken: String? = null,
)

@Serializable
data class StartTrainingImportResponse(
    val importId: String,
    val spreadsheetTitle: String,
    val availableWeekNumbers: List<Int>,
    val replacesLinkedSheet: Boolean,
)


@Serializable
data class TrainingWeekChoiceResponse(
    val importId: String,
    val selectedWeekNumber: Int,
    val tabs: List<TrainingRangeProposalResponse>,
    val workouts: List<WorkoutOptionResponse>,
)

@Serializable
data class TrainingRangeProposalResponse(
    val googleSheetId: Long,
    val tabTitle: String,
    val present: Boolean,
    val startRow: Int? = null,
    val endRow: Int? = null,
    val executionBoundaryColumn: Int? = null,
    val executionHeaderAddress: String? = null,
    val executionHeaderValue: String? = null,
    val boundaryAmbiguous: Boolean,
)

@Serializable data class WorkoutOptionResponse(val id: String, val name: String)

@Serializable
data class TrainingImportResponse(
    val id: String,
    val programId: String?,
    val programName: String,
    val spreadsheetTitle: String,
    val selectedWeekNumber: Int?,
    val state: String,
    val errorDetail: String? = null,
    val tabs: List<TrainingImportTabResponse>,
)

@Serializable
data class TrainingImportTabResponse(
    val importWeekId: String? = null,
    val googleSheetId: Long,
    val tabTitle: String,
    val decision: String? = null,
    val targetWorkoutId: String? = null,
    val newWorkoutName: String? = null,
    val startRow: Int? = null,
    val endRow: Int? = null,
    val executionBoundaryColumn: Int? = null,
    val extractionModel: String? = null,
    val groups: List<TrainingReviewGroupResponse> = emptyList(),
    /** True when this workout week already holds rows applied from the Sheet, i.e. this is a re-pull. */
    val previouslyPulled: Boolean = false,
    /** What the week has now that Apply will archive because the Sheet no longer has it on that row. */
    val removed: List<RemovedMovementResponse> = emptyList(),
)

@Serializable
data class RemovedMovementResponse(val exerciseName: String, val sets: String? = null, val reps: String? = null)

/**
 * The exercise and execution type the app is sure of: SAME_ROW when this Sheet row, with the same
 * movement text, is already linked to a confirmed prescription; NAME for an exact name or alias match
 * whose type comes from that exercise's latest prescription. Never a fuzzy guess.
 */
@Serializable
data class KnownMovementResponse(
    val exerciseId: String,
    val exerciseName: String,
    val executionType: String,
    val source: String,
)

@Serializable
data class FieldChangeResponse(val field: String, val before: String? = null, val after: String? = null)

@Serializable
data class TrainingReviewGroupResponse(
    val label: String,
    val labelAddress: String,
    val kind: String,
    val prescriptions: List<TrainingReviewPrescriptionResponse>,
)

@Serializable
data class TrainingReviewPrescriptionResponse(
    val movement: String,
    val movementAddress: String,
    val executionTypeProposal: String? = null,
    val demoUrl: String? = null,
    val sets: String? = null,
    val rest: String? = null,
    val reps: String? = null,
    val load: String? = null,
    val rir: String? = null,
    val tempo: String? = null,
    val note: String? = null,
    val sourceCells: ExtractedSourceCells,
    val decision: String? = null,
    val exerciseId: String? = null,
    val newExerciseName: String? = null,
    val executionType: String? = null,
    val rememberAsAlias: Boolean = true,
    val known: KnownMovementResponse? = null,
    /** NEW, CHANGED, or UNCHANGED relative to the prescription on the same Sheet row now. */
    val change: String = "NEW",
    val changedFields: List<FieldChangeResponse> = emptyList(),
)

@Serializable
data class PullTrainingWeekRequest(val weekNumber: Int, val googleSheetId: Long? = null)

@Serializable
data class TrainingPullResponse(
    val importId: String,
    val weekNumber: Int,
    val state: String,
    val detail: String?,
)
