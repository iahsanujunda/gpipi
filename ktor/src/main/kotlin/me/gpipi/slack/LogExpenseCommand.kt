package me.gpipi.slack

import java.util.UUID
import me.gpipi.config.dbQuery
import me.gpipi.expense.ExpenseDraftRepository
import me.gpipi.extraction.ExpenseExtractor
import me.gpipi.extraction.ExpenseMessage
import me.gpipi.extraction.ExtractionException
import me.gpipi.inbound.InboundRepository
import org.jetbrains.exposed.v1.jdbc.Database
import org.slf4j.LoggerFactory

private val logExpenseLog = LoggerFactory.getLogger(LogExpenseCommand::class.java)

class LogExpenseCommand(
    private val db: Database,
    private val inboundRepo: InboundRepository,
    private val extractor: ExpenseExtractor,
    private val draftRepo: ExpenseDraftRepository,
    private val slack: SlackClient,
) : SlackCommand {
    // This is the explicit dispatcher default, so it is never selected by matching.
    override fun matches(body: String): Boolean = false

    override suspend fun handle(
        msg: SlackMessage,
        inboundMessageId: UUID,
    ): SlackCommandOutcome {
        val result = try {
            extractor.extract(
                ExpenseMessage(
                    text = msg.text,
                    body = msg.body,
                    senderId = msg.userId,
                    slackTs = msg.ts,
                    senderName = msg.senderName,
                ),
            )
        } catch (ex: ExtractionException) {
            logExpenseLog.error("Expense extraction failed", ex)
            dbQuery(db) {
                inboundRepo.markFailed(inboundMessageId, ex.message)
            }
            slack.postMessage(
                msg.channelId,
                "Couldn't read that one, mind rephrasing?",
            )
            return SlackCommandOutcome.Completed
        }

        val extraction = result.extraction
        val categoryId = result.categoryId
        val categories = result.categories

        val draftId = dbQuery(db) {
            draftRepo.insert(
                inboundMessageId = inboundMessageId,
                userId = msg.userId,
                channelId = msg.channelId,
                amount = extraction.amount,
                currency = extraction.currency,
                merchant = extraction.merchant,
                note = extraction.note,
                predictedCategoryId = categoryId,
                confidence = extraction.confidence,
                model = result.model,
            )
        }

        slack.postCard(
            channel = msg.channelId,
            text = "¥${extraction.amount} · ${extraction.category}",
            blocks = expenseCard(
                draftId = draftId,
                amount = extraction.amount,
                merchant = extraction.merchant,
                predictedCategoryId = categoryId,
                categories = categories,
            ),
        )
        return SlackCommandOutcome.Pending
    }
}
