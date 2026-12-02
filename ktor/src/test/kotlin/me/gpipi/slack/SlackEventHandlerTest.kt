package me.gpipi.slack

import me.gpipi.support.captureLogs
import me.gpipi.support.insertHouseholdMember
import me.gpipi.household.HouseholdMemberRepository
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.coroutines.runBlocking
import me.gpipi.config.dbQuery
import me.gpipi.generated.db.base.public1.InboundMessage
import me.gpipi.inbound.InboundRepository
import me.gpipi.support.PersistenceTest
import org.jetbrains.exposed.v1.jdbc.selectAll

private class FakeCommand(
    val name: String,
    var outcome: SlackCommandOutcome = SlackCommandOutcome.Completed,
    private val match: (String) -> Boolean,
) : SlackCommand {
    var calls = 0
    var failure: Exception? = null
    var lastMessage: SlackMessage? = null

    override fun matches(body: String): Boolean = match(body)

    override suspend fun handle(
        msg: SlackMessage,
        inboundMessageId: UUID,
    ): SlackCommandOutcome {
        calls++
        lastMessage = msg
        failure?.let { throw it }
        return outcome
    }
}

class SlackEventHandlerTest : PersistenceTest() {
    // The bot only acts for household members (migration V23).
    @org.junit.jupiter.api.BeforeEach fun seedMember() = insertHouseholdMember("U1", "Mira")

    private val openCommand = FakeCommand("open") { it == "open" }
    private val defaultCommand = FakeCommand("default") { false }
    private val handler = SlackEventHandler(
        db = db,
        inboundRepo = InboundRepository(),
        members = HouseholdMemberRepository(),
        commands = listOf(openCommand),
        default = defaultCommand,
    )

    private fun envelope(
        eventId: String = "Ev001",
        text: String? = "<@BOT> 1500 ramen",
        type: String = "app_mention",
        user: String = "U1",
    ) = SlackEnvelope(
        type = "event_callback",
        eventId = eventId,
        event = SlackEvent(
            type = type,
            user = user,
            channel = "C1",
            text = text,
            ts = "1751700000.000100",
        ),
    )

    private fun handle(payload: SlackEnvelope) = runBlocking {
        handler.handle(payload)
    }

    private fun inboundCount(): Long = runBlocking {
        dbQuery(db) { InboundMessage.selectAll().count() }
    }

    private fun inboundStatus(): Pair<String, String?> = runBlocking {
        dbQuery(db) {
            val inbound = InboundMessage.selectAll().single()
            inbound[InboundMessage.status] to inbound[InboundMessage.failReason]
        }
    }

    @Test
    fun `a mention from someone who is not a household member is ignored entirely`() {
        val logs = captureLogs(SlackEventHandler::class.java) {
            handle(envelope(text = "<@BOT> open", user = "U-GUEST"))
            handle(envelope(eventId = "Ev002", text = "<@BOT> 1500 ramen", user = "U-GUEST"))
        }

        // Not stored, no command run: a guest can neither log an expense nor mint a login link.
        assertEquals(0L, inboundCount())
        assertEquals(0, openCommand.calls)
        assertEquals(0, defaultCommand.calls)
        // The log names the ID, so "the bot ignored me" can be fixed by adding that row.
        assertEquals(2, logs.count { "U-GUEST" in it && "not a household member" in it })
    }

    @Test
    fun `a member's household display name travels with the message`() {
        handle(envelope(text = "<@BOT> 1500 ramen"))

        assertEquals("Mira", defaultCommand.lastMessage?.senderName)
    }

    @Test
    fun `open body routes to the matching command and reaches COMMAND`() {
        handle(envelope(text = "<@BOT> open"))

        assertEquals(1, openCommand.calls)
        assertEquals(0, defaultCommand.calls)
        assertEquals("COMMAND" to null, inboundStatus())
    }

    @Test
    fun `expense body routes to the default command and remains pending`() {
        defaultCommand.outcome = SlackCommandOutcome.Pending

        handle(envelope(text = "<@BOT> 1500 ramen"))

        assertEquals(0, openCommand.calls)
        assertEquals(1, defaultCommand.calls)
        assertEquals("RECEIVED" to null, inboundStatus())
    }

    @Test
    fun `failed deterministic command reaches FAILED_COMMAND`() {
        openCommand.outcome = SlackCommandOutcome.Failed("nonce mint failed")

        handle(envelope(text = "<@BOT> open"))

        assertEquals("FAILED_COMMAND" to "nonce mint failed", inboundStatus())
    }

    @Test
    fun `unexpected deterministic command exception reaches FAILED_COMMAND`() {
        openCommand.failure = IllegalStateException("unexpected failure")

        handle(envelope(text = "<@BOT> open"))

        assertEquals("FAILED_COMMAND" to "unexpected failure", inboundStatus())
    }

    @Test
    fun `pending outcome from deterministic command is terminalized as a failure`() {
        openCommand.outcome = SlackCommandOutcome.Pending

        handle(envelope(text = "<@BOT> open"))

        assertEquals(
            "FAILED_COMMAND" to "Deterministic command returned a pending outcome.",
            inboundStatus(),
        )
    }

    @Test
    fun `duplicate delivery is captured and dispatched only once`() {
        val payload = envelope(
            eventId = "EvDuplicate",
            text = "<@BOT> open",
        )

        handle(payload)
        handle(payload)

        assertEquals(1, openCommand.calls)
        assertEquals(0, defaultCommand.calls)
        assertEquals(1L, inboundCount())
        assertEquals("COMMAND" to null, inboundStatus())
    }

    @Test
    fun `invalid Slack events are ignored before capture and dispatch`() {
        handle(envelope(eventId = "EvBlank", text = "   "))
        handle(envelope(eventId = "EvWrongType", type = "message"))

        assertEquals(0L, inboundCount())
        assertEquals(0, openCommand.calls)
        assertEquals(0, defaultCommand.calls)
    }
}
