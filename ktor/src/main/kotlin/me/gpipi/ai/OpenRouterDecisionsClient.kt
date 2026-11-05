package me.gpipi.ai

import io.ktor.client.HttpClient
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.slf4j.LoggerFactory

private val decisionsLog = LoggerFactory.getLogger(OpenRouterDecisionsClient::class.java)

@Serializable private data class DecisionAnswerBody(
    val choice: String? = null,
    val noul: Double? = null,
    val confidence: Double? = null,
    val probabilities: Map<String, Double> = emptyMap(),
)
@Serializable private data class DecisionsResponseBody(
    val model: String? = null,
    val answers: Map<String, DecisionAnswerBody> = emptyMap(),
)

data class ChoiceAnswer(
    val choice: String,
    val confidence: Double?,
    val probabilities: Map<String, Double>,
)

data class DecisionResult(
    val answers: Map<String, ChoiceAnswer>,
    val model: String,
    /** Answers to `noul` (yes/no) questions: the probability that the answer is yes. */
    val noulAnswers: Map<String, Double> = emptyMap(),
)

/**
 * OpenRouter's alpha Decisions API, which serves System One models such as Jev: typed
 * questions about a `state`, answered with a choice and its probabilities rather than
 * generated text. Alpha: the request and response shape may change.
 */
class OpenRouterDecisionsClient(
    private val http: HttpClient,
    private val apiKey: String,
    private val model: String,
    apiBaseUrl: String = "https://openrouter.ai/api/alpha",
) {
    private val apiBaseUrl = apiBaseUrl.trimEnd('/')

    suspend fun decide(state: JsonObject, questions: JsonObject): DecisionResult {
        val body = buildJsonObject {
            put("model", model)
            put("state", state)
            put("questions", questions)
        }

        decisionsLog.info("Calling OpenRouter decisions model={} questions={}", model, questions.keys)
        val response = try {
            http.post("$apiBaseUrl/decisions") {
                bearerAuth(apiKey)
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        } catch (ex: CancellationException) {
            throw ex
        } catch (ex: Exception) {
            throw AiException("OpenRouter decisions call failed", ex)
        }
        decisionsLog.info("OpenRouter decisions responded model={} status={}", model, response.status.value)

        if (!response.status.isSuccess()) {
            throw AiException("OpenRouter decisions ${response.status}: ${response.bodyAsText().take(200)}")
        }

        val decoded = try {
            extractionJson.decodeFromString<DecisionsResponseBody>(response.bodyAsText())
        } catch (ex: SerializationException) {
            throw AiException("OpenRouter decisions response was malformed", ex)
        }

        return DecisionResult(
            answers = decoded.answers.mapNotNull { (name, answer) ->
                answer.choice?.let { name to ChoiceAnswer(it, answer.confidence, answer.probabilities) }
            }.toMap(),
            model = decoded.model ?: throw AiException("OpenRouter decisions response had no model"),
            noulAnswers = decoded.answers.mapNotNull { (name, answer) -> answer.noul?.let { name to it } }.toMap(),
        )
    }
}
