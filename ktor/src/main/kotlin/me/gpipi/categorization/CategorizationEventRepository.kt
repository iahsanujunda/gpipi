package me.gpipi.categorization

import java.util.UUID
import me.gpipi.generated.db.base.public1.CategorizationEvent
import me.gpipi.generated.db.base.public1.Category
import me.gpipi.generated.db.base.public1.InboundMessage
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select

/** A message the sender confirmed earlier, with the category they confirmed it under. */
data class PastExpense(
    val message: String,
    val category: String,
)

class CategorizationEventRepository {
    fun insert(
        inboundMessageId: UUID,
        expenseId: UUID,
        predictedCategoryId: UUID,
        finalCategoryId: UUID,
        confidence: Double?,
        model: String?,
    ): UUID {
        val id = UUID.randomUUID()
        CategorizationEvent.insert {
            it[CategorizationEvent.id] = id
            it[CategorizationEvent.inboundMessageId] = inboundMessageId
            it[CategorizationEvent.expenseId] = expenseId
            it[CategorizationEvent.predictedCategoryId] = predictedCategoryId
            it[CategorizationEvent.finalCategoryId] = finalCategoryId
            it[CategorizationEvent.wasCorrected] = predictedCategoryId  != finalCategoryId
            it[CategorizationEvent.confidence] = confidence?.toBigDecimal()
            it[CategorizationEvent.model] = model
        }
        return id
    }

    /** The sender's latest confirmed messages, oldest first, with the bot mention removed. */
    fun recentForSender(userId: String, limit: Int): List<PastExpense> =
        CategorizationEvent
            .join(InboundMessage, JoinType.INNER, CategorizationEvent.inboundMessageId, InboundMessage.id)
            .join(Category, JoinType.INNER, CategorizationEvent.finalCategoryId, Category.id)
            .select(InboundMessage.text, Category.name)
            .where { InboundMessage.userId eq userId }
            .orderBy(InboundMessage.receivedAt, SortOrder.DESC)
            .limit(limit)
            .mapNotNull { row ->
                row[InboundMessage.text]?.let { PastExpense(it.substringAfter('>').trim(), row[Category.name]) }
            }
            .reversed()
}
