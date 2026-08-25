package me.gpipi.account

import java.time.LocalDate
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import me.gpipi.config.dbQuery
import me.gpipi.expense.ExpenseRepository
import me.gpipi.generated.db.base.public1.Expense
import me.gpipi.inbound.InboundRepository
import me.gpipi.support.PersistenceTest
import me.gpipi.support.insertTestAccount
import me.gpipi.support.insertTestCategory
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.exceptions.ExposedSQLException
import org.jetbrains.exposed.v1.jdbc.deleteWhere

class CreditCardFundingPersistenceTest : PersistenceTest() {
    private val repository = AccountRepository()

    private suspend fun expense(accountId: UUID): UUID = dbQuery(db) {
        val categoryId = insertTestCategory(
            name = "Card spending ${UUID.randomUUID()}",
            accountId = accountId,
        )
        val inboundId = InboundRepository().captureOrSkip(
            eventId = "Ev-${UUID.randomUUID()}",
            userId = "U1",
            channelId = "C1",
            text = "4200 OpenRouter",
            slackTs = "1751700000.000100",
        )!!
        ExpenseRepository().insert(
            inboundMessageId = inboundId,
            userId = "U1",
            amount = 4_200,
            currency = "JPY",
            merchant = "OpenRouter",
            note = null,
            categoryId = categoryId,
        )
    }

    @Test
    fun `wallet kind and funding marker checks reject invalid values`() = runBlocking {
        val invalidKind = assertFailsWith<ExposedSQLException> {
            dbQuery(db) { insertTestAccount("Invalid wallet", "BANK") }
        }
        assertEquals("23514", invalidKind.sqlState)

        val cardId = dbQuery(db) { insertTestAccount("JCB card", "CARD") }
        val expenseId = expense(cardId)
        val blankMarker = assertFailsWith<ExposedSQLException> {
            dbQuery(db) {
                repository.insertFundingIgnore(
                    expenseId,
                    LocalDate.parse("2026-06-14"),
                    " ",
                )
            }
        }
        assertEquals("23514", blankMarker.sqlState)
    }

    @Test
    fun `funding primary key keeps the first date and expense deletion is restricted`() =
        runBlocking {
            val cardId = dbQuery(db) { insertTestAccount("JCB card", "CARD") }
            val expenseId = expense(cardId)

            assertTrue(
                dbQuery(db) {
                    repository.insertFundingIgnore(
                        expenseId,
                        LocalDate.parse("2026-06-14"),
                        "U1",
                    )
                },
            )
            assertFalse(
                dbQuery(db) {
                    repository.insertFundingIgnore(
                        expenseId,
                        LocalDate.parse("2026-06-20"),
                        "U2",
                    )
                },
            )
            assertEquals(
                LocalDate.parse("2026-06-14"),
                dbQuery(db) { repository.fundingFor(listOf(expenseId)).getValue(expenseId) },
            )

            val restricted = assertFailsWith<ExposedSQLException> {
                dbQuery(db) { Expense.deleteWhere { Expense.id eq expenseId } }
            }
            assertEquals("23503", restricted.sqlState)
        }
}
