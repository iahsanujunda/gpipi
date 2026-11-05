package me.gpipi

import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.testApplication
import me.gpipi.support.configureWithTestDb
import kotlin.test.*

class ServerTest {

    @Test
    fun `health endpoint returns 200`() = testApplication {
        // loads application.conf → wires configureRouting (health + slack) + configureDatabase.
        // Inject a dummy secret and point db.* at the test container so startup succeeds.
        configureWithTestDb()
        // liveness must answer without a Slack signature
        assertEquals(HttpStatusCode.OK, client.get("/health").status)
    }

    @Test
    fun `readiness endpoint returns 200 when the database answers`() = testApplication {
        configureWithTestDb()
        // readiness round-trips a SELECT 1 through dbQuery against the container DB
        assertEquals(HttpStatusCode.OK, client.get("/health/ready").status)
    }

    @Test
    fun `boots with the chat expense extractor`() = testApplication {
        configureWithTestDb(expenseExtractor = "chat")
        assertEquals(HttpStatusCode.OK, client.get("/health").status)
    }

    @Test
    fun `refuses to boot with an unknown expense extractor`() = testApplication {
        // A typo must stop startup, not surface as a failed extraction on the first Slack message.
        configureWithTestDb(expenseExtractor = "decision")
        val error = assertFailsWith<IllegalStateException> { client.get("/health") }
        assertContains(error.message.orEmpty(), "OPENROUTER_EXPENSE_EXTRACTOR must be 'decisions' or 'chat'")
    }

}
