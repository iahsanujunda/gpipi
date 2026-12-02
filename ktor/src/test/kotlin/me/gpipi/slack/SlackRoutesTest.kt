package me.gpipi.slack

import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import io.ktor.http.content.OutgoingContent
import io.ktor.utils.io.ByteWriteChannel
import io.ktor.utils.io.writeFully
import me.gpipi.MAX_REQUEST_BODY_BYTES
import me.gpipi.support.configureWithTestDb
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFails

class SlackRoutesTest {

    private val secret = "test-signing-secret"

    /** Boots the real application.conf module chain with a known signing secret + test DB. */
    private fun ApplicationTestBuilder.bootWithSecret() = configureWithTestDb(secret)

    @Test
    fun `unsigned request is rejected with 401`() = testApplication {
        bootWithSecret()
        val res = client.post("/slack/events") {
            setBody("""{"type":"event_callback"}""")
        }
        assertEquals(HttpStatusCode.Unauthorized, res.status)
    }

    @Test
    fun `a body over 1 MB is refused with 413 before the signature is even read`() = testApplication {
        bootWithSecret()
        val oversized = "x".repeat((me.gpipi.MAX_REQUEST_BODY_BYTES + 1).toInt())
        val res = client.post("/slack/events") {
            header("X-Slack-Request-Timestamp", Instant.now().epochSecond.toString())
            header("X-Slack-Signature", "v0=not-checked")
            setBody(oversized)
        }
        assertEquals(HttpStatusCode.PayloadTooLarge, res.status)
    }

    @Test
    fun `a body over 1 MB streamed in pieces without Content-Length is refused with 413`() = testApplication {
        bootWithSecret()
        // An attacker can omit Content-Length and stream chunks, so the cap must count bytes as
        // they arrive rather than trust a declared length.
        val chunk = ByteArray(64 * 1024) { 'x'.code.toByte() }
        val chunks = (MAX_REQUEST_BODY_BYTES / chunk.size + 2).toInt()
        val streamed = object : OutgoingContent.WriteChannelContent() {
            override val contentLength: Long? = null
            override suspend fun writeTo(channel: ByteWriteChannel) {
                repeat(chunks) {
                    channel.writeFully(chunk)
                    channel.flush()
                }
            }
        }
        val res = client.post("/slack/events") {
            header("X-Slack-Request-Timestamp", Instant.now().epochSecond.toString())
            header("X-Slack-Signature", "v0=not-checked")
            setBody(streamed)
        }
        assertEquals(HttpStatusCode.PayloadTooLarge, res.status)
    }

    @Test
    fun `a body just under 1 MB still reaches the signature check`() = testApplication {
        bootWithSecret()
        val res = client.post("/slack/events") {
            setBody("x".repeat((me.gpipi.MAX_REQUEST_BODY_BYTES - 1).toInt()))
        }
        assertEquals(HttpStatusCode.Unauthorized, res.status)
    }

    @Test
    fun `signed url_verification echoes the challenge`() = testApplication {
        bootWithSecret()
        // The exact handshake Slack sends when you set the Request URL.
        val body = """{"type":"url_verification","challenge":"abc123"}"""
        val ts = Instant.now().epochSecond
        val res = client.post("/slack/events") {
            header("X-Slack-Request-Timestamp", ts.toString())
            header("X-Slack-Signature", slackSignature(secret, ts, body))
            setBody(body)
        }
        assertEquals(HttpStatusCode.OK, res.status)
        assertEquals("abc123", res.bodyAsText())
    }

    @Test
    fun `signed retry short-circuits to 200`() = testApplication {
        bootWithSecret()
        val body = """{"type":"event_callback"}"""
        val ts = Instant.now().epochSecond
        val res = client.post("/slack/events") {
            header("X-Slack-Request-Timestamp", ts.toString())
            header("X-Slack-Signature", slackSignature(secret, ts, body))
            header("X-Slack-Retry-Num", "1")
            setBody(body)
        }
        assertEquals(HttpStatusCode.OK, res.status)
    }

    @Test
    fun `signed event acks 200`() = testApplication {
        bootWithSecret()
        val body = """{"type":"event_callback"}"""
        val ts = Instant.now().epochSecond
        val res = client.post("/slack/events") {
            header("X-Slack-Request-Timestamp", ts.toString())
            header("X-Slack-Signature", slackSignature(secret, ts, body))
            setBody(body)
        }
        assertEquals(HttpStatusCode.OK, res.status)
    }

    @Test
    fun `refuses to boot when the signing secret is blank`() = testApplication {
        // Regression guard for the misconfigured-boot class of bug: a blank secret must fail
        // startup loudly, never run silently unverifiable. DB is valid so we prove the failure
        // is the secret check, not an unrelated DB connection error.
        configureWithTestDb(signingSecret = "")
        val ex = assertFails { startApplication() }
        assertContains(ex.message.orEmpty(), "SLACK_SIGNING_SECRET")
    }
}
