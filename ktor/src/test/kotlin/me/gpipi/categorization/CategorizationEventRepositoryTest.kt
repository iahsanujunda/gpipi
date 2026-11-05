package me.gpipi.categorization

import java.time.OffsetDateTime
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import me.gpipi.config.dbQuery
import me.gpipi.expense.ExpenseRepository
import me.gpipi.extraction.Extraction
import me.gpipi.generated.db.base.public1.CategorizationEvent
import me.gpipi.generated.db.base.public1.Category
import me.gpipi.generated.db.base.public1.InboundMessage
import me.gpipi.inbound.InboundRepository
import me.gpipi.support.PersistenceTest
import me.gpipi.support.insertTestCategory
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

class CategorizationEventRepositoryTest : PersistenceTest() {
    private val repo = CategorizationEventRepository()
    private val expenseRepository = ExpenseRepository()
    private val inboundRepository = InboundRepository()

    private fun <T> query(block: () -> T): T = runBlocking { dbQuery(db) { block() } }

    private fun givenInbound(eventId: String = "Ev001"): UUID = runBlocking {
        dbQuery(db) { inboundRepository.captureOrSkip(eventId, "U1", "C1", "7500 tokyu store", "1751700000.000100") }!!
    }

    private fun givenCategory(name: String): UUID = query {
        insertTestCategory(name = name, description = "desc for $name", amount = 60_000L)
    }

    private fun givenExpense(msgId: UUID, catId: UUID): UUID = query {
        expenseRepository.insert(
            Extraction(amount = 7500, currency = "JPY", merchant = "Tokyu Store",
                category = "Monthly Groceries", confidence = 0.7, note = null),
            inboundMessageId = msgId, userId = "U1", categoryId = catId,
        )
    }

    @Test
    fun `records a labeled event linking inbound, expense, and both categories`() {
        val msgId = givenInbound()
        val predicted = givenCategory("Convenience Store")
        val expenseId = givenExpense(msgId, predicted)

        val eventId = query {
            repo.insert(
                inboundMessageId = msgId, expenseId = expenseId,
                predictedCategoryId = predicted, finalCategoryId = predicted,
                confidence = 0.7, model = "qwen/qwen3-instruct",
            )
        }

        val row = query { CategorizationEvent.selectAll().single() }
        assertEquals(eventId, row[CategorizationEvent.id])
        assertEquals(msgId, row[CategorizationEvent.inboundMessageId])
        assertEquals(expenseId, row[CategorizationEvent.expenseId])
        assertEquals(predicted, row[CategorizationEvent.predictedCategoryId])
        assertEquals(predicted, row[CategorizationEvent.finalCategoryId])
        assertEquals("qwen/qwen3-instruct", row[CategorizationEvent.model])
        assertEquals(0.7, row[CategorizationEvent.confidence]!!.toDouble())
    }

    @Test
    fun `was_corrected is false when prediction equals final`() {
        val msgId = givenInbound()
        val cat = givenCategory("Convenience Store")
        val expenseId = givenExpense(msgId, cat)

        query { repo.insert(msgId, expenseId, predictedCategoryId = cat, finalCategoryId = cat, confidence = 0.9, model = null) }

        assertFalse(query { CategorizationEvent.selectAll().single()[CategorizationEvent.wasCorrected] })
    }

    @Test
    fun `was_corrected is true when the user changed the category`() {
        val msgId = givenInbound()
        val predicted = givenCategory("Convenience Store")
        val corrected = givenCategory("Monthly Groceries")
        val expenseId = givenExpense(msgId, corrected)   // expense carries the FINAL category

        query { repo.insert(msgId, expenseId, predictedCategoryId = predicted, finalCategoryId = corrected, confidence = 0.55, model = null) }

        val row = query { CategorizationEvent.selectAll().single() }
        assertTrue(row[CategorizationEvent.wasCorrected])
        assertEquals(predicted, row[CategorizationEvent.predictedCategoryId])
        assertEquals(corrected, row[CategorizationEvent.finalCategoryId])
    }

    @Test
    fun `nullable confidence and model persist as null`() {
        val msgId = givenInbound()
        val cat = givenCategory("Other")
        val expenseId = givenExpense(msgId, cat)

        query { repo.insert(msgId, expenseId, predictedCategoryId = cat, finalCategoryId = cat, confidence = null, model = null) }

        val row = query { CategorizationEvent.selectAll().single() }
        assertNull(row[CategorizationEvent.confidence])
        assertNull(row[CategorizationEvent.model])
    }

    @Test
    fun `recentForSender returns the sender's latest confirmed messages oldest first`() {
        val predicted = givenCategory("Leisure")
        val eatingOut = givenCategory("Eating Out")
        val transport = givenCategory("Transport")
        givenConfirmed("Ev1", "U1", "<@BOT> 900 ramen", predicted, eatingOut, minutesAgo = 30)
        givenConfirmed("Ev2", "U1", "<@BOT> 220 bus", transport, transport, minutesAgo = 20)
        givenConfirmed("Ev3", "U2", "<@BOT> 5000 sushi", eatingOut, eatingOut, minutesAgo = 15)
        givenConfirmed("Ev4", "U1", "<@BOT> 1200 komeda", predicted, eatingOut, minutesAgo = 10)

        val past = query { repo.recentForSender("U1", limit = 2) }

        assertEquals(
            listOf(PastExpense("220 bus", "Transport"), PastExpense("1200 komeda", "Eating Out")),
            past,
        )
    }

    private fun givenConfirmed(
        eventId: String,
        userId: String,
        text: String,
        predicted: UUID,
        final: UUID,
        minutesAgo: Long,
    ) = query {
        val msgId = inboundRepository.captureOrSkip(eventId, userId, "C1", text, "1751700000.000100")!!
        InboundMessage.update({ InboundMessage.id eq msgId }) {
            it[receivedAt] = OffsetDateTime.now().minusMinutes(minutesAgo)
        }
        val expenseId = expenseRepository.insert(
            Extraction(amount = 100, merchant = null, category = "any", confidence = 0.5),
            inboundMessageId = msgId, userId = userId, categoryId = final,
        )
        repo.insert(msgId, expenseId, predictedCategoryId = predicted, finalCategoryId = final, confidence = 0.5, model = null)
    }
}
