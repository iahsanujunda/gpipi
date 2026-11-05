package me.gpipi.extraction

import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.slot
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import me.gpipi.ai.AiException
import me.gpipi.ai.ChoiceAnswer
import me.gpipi.ai.DecisionResult
import me.gpipi.ai.OpenRouterDecisionsClient
import me.gpipi.categorization.CategorizationEventRepository
import me.gpipi.category.ActiveCategoryCatalog
import me.gpipi.category.CategoryRepository
import me.gpipi.category.CategoryRow
import me.gpipi.config.dbQuery
import me.gpipi.expense.ExpenseRepository
import me.gpipi.inbound.InboundRepository
import me.gpipi.support.PersistenceTest
import me.gpipi.support.insertTestCategory

/**
 * Real Testcontainers DB for the category catalog and sender history; mocked Decisions client
 * and chat fallback so nothing hits the network.
 */
class DecisionExtractionServiceTest : PersistenceTest() {
    private val client = mockk<OpenRouterDecisionsClient>()
    private val fallback = mockk<ExpenseExtractor>()
    private val eventRepo = CategorizationEventRepository()
    private val testModel = "typesafe/jev-1.14-20260917"

    private fun <T> query(block: () -> T): T = runBlocking { dbQuery(db) { block() } }
    private fun service() = DecisionExtractionService(
        db = db,
        activeCategories = ActiveCategoryCatalog(db, CategoryRepository()),
        eventRepo = eventRepo,
        client = client,
        senderNames = mapOf("U1" to "Mira"),
        fallback = fallback,
    )

    private fun message(body: String, senderId: String = "U1") = ExpenseMessage(
        text = "<@BOT> $body",
        body = body,
        senderId = senderId,
        slackTs = "1751700000.000100",
    )

    private fun seedCategory(name: String, description: String = "desc for $name"): UUID = query {
        insertTestCategory(name = name, description = description)
    }

    private fun givenConfirmed(eventId: String, text: String, categoryId: UUID, userId: String = "U1") = query {
        val msgId = InboundRepository().captureOrSkip(eventId, userId, "C1", text, "1751600000.000100")!!
        val expenseId = ExpenseRepository().insert(
            Extraction(amount = 100, category = "any", confidence = 0.5),
            inboundMessageId = msgId, userId = userId, categoryId = categoryId,
        )
        eventRepo.insert(msgId, expenseId, categoryId, categoryId, confidence = 0.5, model = null)
    }

    private fun decision(
        vararg answers: Pair<String, String>,
        confidence: Double = 0.8,
        noteGate: Double? = null,
    ) = DecisionResult(
        answers = answers.associate { (name, choice) -> name to ChoiceAnswer(choice, confidence, mapOf(choice to 0.9)) },
        model = testModel,
        noulAnswers = listOfNotNull(noteGate?.let { "note_gate" to it }).toMap(),
    )

    // --- candidates (pure) ---

    @Test
    fun `candidates list each written number and word spans that never cross one`() {
        val candidates = ExtractionCandidates.from("kopi 1,700 roti bakar")

        assertEquals(listOf("1700"), candidates.amounts)
        assertEquals(listOf("kopi", "roti", "roti bakar", "bakar"), candidates.spans)
    }

    @Test
    fun `candidates treat yen-marked numbers as amounts rather than words`() {
        val candidates = ExtractionCandidates.from("¥1,500 famima 300円")

        assertEquals(listOf("1500", "300"), candidates.amounts)
        assertEquals(listOf("famima"), candidates.spans)
    }

    @Test
    fun `parseSenderNames reads id=name pairs and skips malformed entries`() {
        assertEquals(
            mapOf("U1" to "Panda", "U2" to "Mira (manda)"),
            DecisionExtractionService.parseSenderNames("U1=Panda; U2=Mira (manda);broken;=x;"),
        )
    }

    // --- extract() ---

    @Test
    fun `extract sends sender, Japan time, history, and asks only what the message leaves open`() {
        val eatingOut = seedCategory("Eating Out", "restaurants, cafes")
        val transport = seedCategory("Transport", "trains, buses")
        givenConfirmed("Ev1", "<@BOT> 900 ramen", eatingOut)
        givenConfirmed("Ev2", "<@BOT> 220 bus", transport, userId = "U2")
        val state = slot<JsonObject>()
        val questions = slot<JsonObject>()
        coEvery { client.decide(capture(state), capture(questions)) } returns
            decision("category" to "Eating Out", "merchant" to "komeda", "note" to "none", confidence = 0.67)

        val result = runBlocking { service().extract(message("1870 komeda")) }

        assertEquals("1870 komeda", state.captured["message"]!!.jsonPrimitive.content)
        assertEquals("Mira", state.captured["sender"]!!.jsonPrimitive.content)
        assertEquals("Saturday 16:20 (Japan time)", state.captured["sent_at"]!!.jsonPrimitive.content)
        val past = state.captured["past_expenses_by_this_sender"]!!.jsonArray.map { it.jsonObject }
        assertEquals(listOf("900 ramen"), past.map { it["message"]!!.jsonPrimitive.content })
        assertEquals(listOf("Eating Out"), past.map { it["category"]!!.jsonPrimitive.content })
        assertEquals(setOf("category", "merchant", "note", "note_gate"), questions.captured.keys)
        assertEquals("noul", questions.captured["note_gate"]!!.jsonObject["type"]!!.jsonPrimitive.content)
        val criteria = questions.captured["category"]!!.jsonObject["criteria"]!!.jsonObject
        assertEquals("restaurants, cafes", criteria["Eating Out"]!!.jsonPrimitive.content)
        assertEquals(setOf("komeda", "none"), questions.captured["merchant"]!!.jsonObject["criteria"]!!.jsonObject.keys)

        assertEquals(1870L, result.extraction.amount)
        assertEquals("Eating Out", result.extraction.category)
        assertEquals(eatingOut, result.categoryId)
        assertEquals("komeda", result.extraction.merchant)
        assertNull(result.extraction.note)
        assertEquals(0.67, result.extraction.confidence)
        assertEquals(testModel, result.model)
    }

    @Test
    fun `extract leaves out sender and history it does not have`() {
        seedCategory("Eating Out")
        val state = slot<JsonObject>()
        coEvery { client.decide(capture(state), any()) } returns decision("category" to "Eating Out")

        runBlocking { service().extract(message("1500 ramen", senderId = "U9")) }

        assertFalse("sender" in state.captured)
        assertFalse("past_expenses_by_this_sender" in state.captured)
    }

    @Test
    fun `extract asks for the amount when the message has several numbers`() {
        seedCategory("Groceries")
        val questions = slot<JsonObject>()
        coEvery { client.decide(any(), capture(questions)) } returns
            decision("category" to "Groceries", "amount" to "300", "merchant" to "eggs", "note" to "none")

        val result = runBlocking { service().extract(message("2 eggs 300")) }

        assertEquals(setOf("2", "300"), questions.captured["amount"]!!.jsonObject["criteria"]!!.jsonObject.keys)
        assertEquals(300L, result.extraction.amount)
    }

    @Test
    fun `extract keeps the note when the yes-no gate says an item is named`() {
        seedCategory("Groceries")
        coEvery { client.decide(any(), any()) } returns
            decision("category" to "Groceries", "merchant" to "ito", "note" to "beras", noteGate = 0.93)

        val result = runBlocking { service().extract(message("3000 beras ito")) }

        assertEquals("beras", result.extraction.note)
        assertEquals("ito", result.extraction.merchant)
    }

    @Test
    fun `extract drops the note when the yes-no gate is below one half or missing`() {
        seedCategory("Groceries")
        coEvery { client.decide(any(), any()) } returnsMany listOf(
            decision("category" to "Groceries", "note" to "ito", noteGate = 0.3),
            decision("category" to "Groceries", "note" to "ito"),
        )

        assertNull(runBlocking { service().extract(message("3000 ito")) }.extraction.note)
        assertNull(runBlocking { service().extract(message("3000 ito")) }.extraction.note)
    }

    @Test
    fun `extract drops a note made only of category-name words`() {
        seedCategory("Weekly Groceries")
        coEvery { client.decide(any(), any()) } returns
            decision("category" to "Weekly Groceries", "note" to "Groceries", noteGate = 0.9)

        val result = runBlocking { service().extract(message("2470 groceries")) }

        assertNull(result.extraction.note)
    }

    @Test
    fun `extract keeps item words as the note, not the merchant, when both picked them`() {
        seedCategory("Eating Out")
        coEvery { client.decide(any(), any()) } returns
            decision("category" to "Eating Out", "merchant" to "kopi roti", "note" to "kopi roti", noteGate = 0.96)

        val result = runBlocking { service().extract(message("930 kopi roti")) }

        assertEquals("kopi roti", result.extraction.note)
        assertNull(result.extraction.merchant)
    }

    @Test
    fun `extract uses the chosen option's probability when the model reports no confidence`() {
        seedCategory("Eating Out")
        coEvery { client.decide(any(), any()) } returns DecisionResult(
            answers = mapOf("category" to ChoiceAnswer("Eating Out", confidence = null, mapOf("Eating Out" to 0.73))),
            model = testModel,
        )

        val result = runBlocking { service().extract(message("1500 ramen")) }

        assertEquals(0.73, result.extraction.confidence)
    }

    @Test
    fun `extract rejects a category that was not offered`() {
        seedCategory("Eating Out")
        coEvery { client.decide(any(), any()) } returns decision("category" to "Retired Category")

        val error = assertFailsWith<ExtractionException> { runBlocking { service().extract(message("1500 ramen")) } }

        assertEquals("Model returned unknown category 'Retired Category'", error.message)
    }

    @Test
    fun `extract fails when several numbers are written and no amount comes back`() {
        seedCategory("Groceries")
        coEvery { client.decide(any(), any()) } returns decision("category" to "Groceries")

        val error = assertFailsWith<ExtractionException> { runBlocking { service().extract(message("2 eggs 300")) } }

        assertEquals("Decision had no usable amount", error.message)
    }

    @Test
    fun `extract hands a message with no written number to the chat extractor`() {
        val chatResult = ExtractionResult(
            extraction = Extraction(amount = 1000, category = "Eating Out", confidence = 0.6),
            categoryId = UUID.randomUUID(),
            categories = emptyList<CategoryRow>(),
            model = "deepseek/deepseek-v4-flash",
        )
        val msg = message("千円 conbini")
        coEvery { fallback.extract(msg) } returns chatResult

        val result = runBlocking { service().extract(msg) }

        assertSame(chatResult, result)
        coVerify(exactly = 0) { client.decide(any(), any()) }
    }

    @Test
    fun `extract falls back to the chat extractor when the Decisions call fails`() {
        seedCategory("Eating Out")
        val chatResult = ExtractionResult(
            extraction = Extraction(amount = 1500, category = "Eating Out", confidence = 0.6),
            categoryId = UUID.randomUUID(),
            categories = emptyList<CategoryRow>(),
            model = "deepseek/deepseek-v4-flash",
        )
        val msg = message("1500 ramen")
        coEvery { client.decide(any(), any()) } throws AiException("OpenRouter decisions 503")
        coEvery { fallback.extract(msg) } returns chatResult

        val result = runBlocking { service().extract(msg) }

        assertSame(chatResult, result)
    }
}
