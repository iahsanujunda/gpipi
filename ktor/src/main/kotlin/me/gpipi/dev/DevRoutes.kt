package me.gpipi.dev

import io.ktor.http.HttpStatusCode
import io.ktor.server.application.log
import io.ktor.server.request.receiveText
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import java.time.Instant
import kotlinx.serialization.Serializable
import me.gpipi.extraction.ExpenseExtractor
import me.gpipi.extraction.ExpenseMessage
import me.gpipi.extraction.ExtractionException

// Runs the configured extractor, so it exercises the same path as Slack. `?user=<slack id>`
// stands in for the sender, which lets the decisions extractor use that sender's history.
fun Route.devRoutes(extractor: ExpenseExtractor) {
    post("/dev/extract") {
        val text = call.receiveText()
        if (text.isBlank()) return@post call.respond(HttpStatusCode.BadRequest, ExtractError("empty body"))
        val message = ExpenseMessage(
            text = text,
            body = text.substringAfter('>').trim(),
            senderId = call.request.queryParameters["user"] ?: "dev",
            slackTs = Instant.now().epochSecond.toString(),
        )
        try {
            call.respond(extractor.extract(message).extraction)
        } catch (ex: ExtractionException) {
            call.application.log.error("Development extraction failed", ex)
            call.respond(HttpStatusCode.UnprocessableEntity, ExtractError(ex.message))
        }
    }
}

@Serializable data class ExtractError(val error: String?)
