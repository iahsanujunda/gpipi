package me.gpipi.extraction

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import me.gpipi.ai.AiException
import me.gpipi.ai.DecisionResult
import me.gpipi.ai.OpenRouterDecisionsClient
import me.gpipi.categorization.CategorizationEventRepository
import me.gpipi.categorization.PastExpense
import me.gpipi.category.ActiveCategoryReader
import me.gpipi.category.CategoryRow
import me.gpipi.config.dbQuery
import org.jetbrains.exposed.v1.jdbc.Database
import org.slf4j.LoggerFactory

private const val CATEGORY_INSTRUCTIONS =
    "Which household budget category should this expense be recorded under? Use the sender, the time it " +
        "was sent, and the sender's past confirmed expenses as evidence; when a past expense closely " +
        "matches, prefer its category unless the message states a different purpose."
private const val NONE = "none"
private const val NOTE_GATE = "note_gate"
// Tuned with scripts/categorization-probe (variant jev-note-final): higher thresholds drop real items.
private const val NOTE_GATE_THRESHOLD = 0.5
private const val HISTORY_LIMIT = 40
private val WHITESPACE = Regex("""\s+""")
private val JAPAN = ZoneId.of("Asia/Tokyo")
private val SENT_AT = DateTimeFormatter.ofPattern("EEEE HH:mm", Locale.ENGLISH)
private val log = LoggerFactory.getLogger(DecisionExtractionService::class.java)

/**
 * Extracts an expense with one request to a Decisions model such as Jev. The category is a
 * choice among the active categories; amount, merchant, and note are choices among candidates
 * found in the message, so the model cannot invent a value. The model also sees the sender,
 * the time sent, and the sender's recent confirmed messages.
 *
 * The note is what was bought or paid for. Asked alone, the model names an item in almost every
 * message, so a yes/no question gates it, and a note made only of category-name words is dropped.
 *
 * A message with no written number has no amount to choose, and the Decisions API is alpha,
 * so both cases go to [fallback], the chat-model extractor.
 */
class DecisionExtractionService(
    private val db: Database,
    private val activeCategories: ActiveCategoryReader,
    private val eventRepo: CategorizationEventRepository,
    private val client: OpenRouterDecisionsClient,
    private val senderNames: Map<String, String>,
    private val fallback: ExpenseExtractor,
) : ExpenseExtractor {
    override suspend fun extract(message: ExpenseMessage): ExtractionResult {
        val candidates = ExtractionCandidates.from(message.body)
        if (candidates.amounts.isEmpty()) {
            log.info("No written amount to choose from; using the chat extractor")
            return fallback.extract(message)
        }

        val categories = activeCategories.current()
        val past = dbQuery(db) { eventRepo.recentForSender(message.senderId, HISTORY_LIMIT) }
        val decision = try {
            client.decide(buildState(message, past), buildQuestions(categories, candidates))
        } catch (ex: AiException) {
            log.warn("Decisions call failed; using the chat extractor", ex)
            return fallback.extract(message)
        }
        return toResult(decision, categories, candidates)
    }

    internal fun buildState(message: ExpenseMessage, past: List<PastExpense>): JsonObject = buildJsonObject {
        put("message", message.body)
        senderNames[message.senderId]?.let { put("sender", it) }
        message.slackTs.substringBefore('.').toLongOrNull()?.let { seconds ->
            put("sent_at", "${SENT_AT.format(Instant.ofEpochSecond(seconds).atZone(JAPAN))} (Japan time)")
        }
        if (past.isNotEmpty()) {
            putJsonArray("past_expenses_by_this_sender") {
                past.forEach { addJsonObject { put("message", it.message); put("category", it.category) } }
            }
        }
    }

    internal fun buildQuestions(categories: List<CategoryRow>, candidates: ExtractionCandidates): JsonObject =
        buildJsonObject {
            putChoice("category", CATEGORY_INSTRUCTIONS, categories.associate { it.name to it.description })
            if (candidates.amounts.size > 1) {
                putChoice(
                    "amount",
                    "Which number in the message is the amount paid, in yen?",
                    candidates.amounts.associateWith { "The number $it" },
                )
            }
            if (candidates.spans.isNotEmpty()) {
                val spans = candidates.spans.associateWith { "The words \"$it\"" }
                putChoice(
                    "merchant",
                    "Which words in the message name the shop, business, or place where the money was spent?",
                    spans + (NONE to "No shop, business, or place is named."),
                )
                putChoice(
                    "note",
                    "Which words in the message say what was bought or paid for?",
                    candidates.spans.associateWith { "The words \"$it\" name what was bought or paid for." } +
                        (NONE to "The message names no item or service, only the amount, the shop, or who it was for."),
                )
                putJsonObject(NOTE_GATE) {
                    put("type", "noul")
                    put(
                        "instructions",
                        "Does the message name what was bought or paid for, an item or a service, apart from the shop's name?",
                    )
                }
            }
        }

    private fun toResult(
        decision: DecisionResult,
        categories: List<CategoryRow>,
        candidates: ExtractionCandidates,
    ): ExtractionResult {
        val answer = decision.answers["category"]
            ?: throw ExtractionException("Decision had no category answer")
        val category = categories.firstOrNull { it.name == answer.choice }
            ?: throw ExtractionException("Model returned unknown category '${answer.choice}'")
        val amount = (decision.answers["amount"]?.choice ?: candidates.amounts.singleOrNull())?.toLongOrNull()
            ?: throw ExtractionException("Decision had no usable amount")
        val span = { field: String -> decision.answers[field]?.choice?.takeUnless { it == NONE } }
        val categoryWords = categories.flatMap { it.name.lowercase().split(WHITESPACE) }.toSet()
        val note = span("note")
            ?.takeIf { (decision.noulAnswers[NOTE_GATE] ?: 0.0) >= NOTE_GATE_THRESHOLD }
            ?.takeUnless { categoryWords.containsAll(it.lowercase().split(WHITESPACE)) }
        // Without a shop, the merchant question tends to pick the item words; the note owns them.
        val merchant = span("merchant")?.takeUnless { note != null && it.equals(note, ignoreCase = true) }

        return ExtractionResult(
            extraction = Extraction(
                amount = amount,
                currency = "JPY",
                merchant = merchant,
                category = category.name,
                confidence = answer.confidence ?: answer.probabilities[answer.choice] ?: 0.0,
                note = note,
            ),
            categoryId = category.id,
            categories = categories,
            model = decision.model,
        )
    }

    private fun kotlinx.serialization.json.JsonObjectBuilder.putChoice(
        name: String,
        instructions: String,
        criteria: Map<String, String>,
    ) = putJsonObject(name) {
        put("type", "choice")
        put("instructions", instructions)
        putJsonObject("criteria") { criteria.forEach { (option, description) -> put(option, description) } }
    }

    companion object {
        /** `SLACK_SENDER_NAMES`: `U123=Panda;U456=Mira`. Unlisted senders are sent without a name. */
        fun parseSenderNames(raw: String): Map<String, String> =
            raw.split(';')
                .map { it.split('=', limit = 2).map(String::trim) }
                .filter { it.size == 2 && it.all(String::isNotEmpty) }
                .associate { (id, name) -> id to name }
    }
}

/**
 * What the model may pick from: every number written in the message, and every run of one to
 * three words between them. Spans never cross a number, so each one is verbatim message text.
 */
data class ExtractionCandidates(
    val amounts: List<String>,
    val spans: List<String>,
) {
    companion object {
        private val NUMBER = Regex("""\d[\d,]*""")
        private val AMOUNT_WORD = Regex("""^¥?\d[\d,]*(円|jpy|yen)?$""", RegexOption.IGNORE_CASE)

        fun from(message: String): ExtractionCandidates {
            val amounts = NUMBER.findAll(message).map { it.value.replace(",", "") }.distinct().toList()
            val segments = mutableListOf(mutableListOf<String>())
            message.split(Regex("""\s+""")).filter(String::isNotEmpty).forEach { word ->
                if (AMOUNT_WORD.matches(word)) segments += mutableListOf<String>() else segments.last() += word
            }
            val spans = segments.flatMap { words ->
                words.indices.flatMap { start ->
                    (1..3).filter { start + it <= words.size }.map { words.subList(start, start + it).joinToString(" ") }
                }
            }.distinct()
            return ExtractionCandidates(amounts, spans)
        }
    }
}
