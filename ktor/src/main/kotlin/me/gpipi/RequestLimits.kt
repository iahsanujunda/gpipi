package me.gpipi

import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.plugins.bodylimit.RequestBodyLimit

/**
 * Largest request body any route accepts. The biggest legitimate bodies are Slack event and
 * interaction payloads and reviewed training drafts, all far below this.
 */
const val MAX_REQUEST_BODY_BYTES: Long = 1024 * 1024

/**
 * Caps every request body. Ktor buffers a body completely when a route reads it, and the Slack
 * routes must read the raw body before they can check its signature, so without a cap anyone
 * could make the app buffer an arbitrarily large unauthenticated body.
 */
fun Application.configureRequestLimits() {
    install(RequestBodyLimit) {
        bodyLimit { MAX_REQUEST_BODY_BYTES }
    }
}
