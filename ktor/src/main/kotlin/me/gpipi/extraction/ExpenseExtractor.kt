package me.gpipi.extraction

/** A Slack expense message plus what an extractor may use besides its text. */
data class ExpenseMessage(
    val text: String,     // full Slack text, bot mention included
    val body: String,     // text after the bot mention
    val senderId: String,
    val slackTs: String,
    /** The household display name the model sees as the sender (household_member.display_name). */
    val senderName: String? = null,
)

/**
 * Turns an expense message into an extraction. [ExtractionService] (chat model) and
 * [DecisionExtractionService] (Decisions model) both implement it; `openrouter.expenseExtractor`
 * picks which one handles Slack messages.
 */
fun interface ExpenseExtractor {
    suspend fun extract(message: ExpenseMessage): ExtractionResult
}
