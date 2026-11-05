package me.gpipi.ai

import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.response.respondText
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import me.gpipi.configureSerialization

class OpenRouterDecisionsClientTest {
    @Test
    fun `decide sends model, state, and questions and returns each choice and yes-no answer`() = testApplication {
        lateinit var requestBody: JsonObject
        application {
            configureSerialization()
            routing {
                post("/api/alpha/decisions") {
                    requestBody = call.receive()
                    call.respond(decisionsResponse(model = "typesafe/jev-1.14-20260917"))
                }
            }
        }

        val result = client(model = "typesafe/jev-1.14").decide(state(), questions())

        assertEquals("typesafe/jev-1.14", requestBody["model"]!!.jsonPrimitive.content)
        assertEquals("1500 ramen", requestBody["state"]!!.jsonObject["message"]!!.jsonPrimitive.content)
        assertEquals("choice", requestBody["questions"]!!.jsonObject["category"]!!.jsonObject["type"]!!.jsonPrimitive.content)
        val category = result.answers.getValue("category")
        assertEquals("Eating Out", category.choice)
        assertEquals(0.67, category.confidence)
        assertEquals(0.78, category.probabilities["Eating Out"])
        assertEquals(mapOf("note_gate" to 0.87), result.noulAnswers)
        assertEquals(setOf("category"), result.answers.keys)
        assertEquals("typesafe/jev-1.14-20260917", result.model)
    }

    @Test
    fun `decide rejects a response without a model`() = testApplication {
        application {
            configureSerialization()
            routing {
                post("/api/alpha/decisions") { call.respond(decisionsResponse(model = null)) }
            }
        }

        val error = assertFailsWith<AiException> { client().decide(state(), questions()) }

        assertEquals("OpenRouter decisions response had no model", error.message)
    }

    @Test
    fun `decide wraps an error status as an AiException`() = testApplication {
        application {
            routing {
                post("/api/alpha/decisions") {
                    call.respondText("""{"error":"bad question"}""", status = HttpStatusCode.BadRequest)
                }
            }
        }

        val error = assertFailsWith<AiException> { client().decide(state(), questions()) }

        assertEquals("OpenRouter decisions 400 Bad Request: {\"error\":\"bad question\"}", error.message)
    }

    @Test
    fun `decide wraps a malformed response as an AiException`() = testApplication {
        application {
            routing {
                post("/api/alpha/decisions") { call.respondText("not json") }
            }
        }

        val error = assertFailsWith<AiException> { client().decide(state(), questions()) }

        assertEquals("OpenRouter decisions response was malformed", error.message)
    }

    private fun ApplicationTestBuilder.client(model: String = "requested/model") = OpenRouterDecisionsClient(
        http = createClient { install(ContentNegotiation) { json() } },
        apiKey = "test-key",
        model = model,
        apiBaseUrl = "/api/alpha",
    )

    private fun state() = buildJsonObject { put("message", "1500 ramen") }

    private fun questions() = buildJsonObject {
        putJsonObject("category") {
            put("type", "choice")
            put("instructions", "Which category?")
            putJsonObject("criteria") { put("Eating Out", "restaurants"); put("Transport", "trains") }
        }
    }

    private fun decisionsResponse(model: String?) = buildJsonObject {
        model?.let { put("model", it) }
        putJsonObject("answers") {
            putJsonObject("category") {
                put("type", "choice")
                put("choice", "Eating Out")
                put("confidence", 0.67)
                putJsonObject("probabilities") { put("Eating Out", 0.78); put("Transport", 0.22) }
            }
            putJsonObject("note_gate") { put("type", "noul"); put("noul", 0.87) }
        }
        putJsonObject("usage") { put("input_tokens", 120); put("cost", 0.000005) }
    }
}
