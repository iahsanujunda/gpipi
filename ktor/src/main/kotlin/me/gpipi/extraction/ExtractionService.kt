package me.gpipi.extraction

import java.util.UUID
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import me.gpipi.ai.ExtractionSpec
import me.gpipi.ai.OpenRouterClient
import me.gpipi.ai.extractStructured
import me.gpipi.category.ActiveCategoryReader
import me.gpipi.category.CategoryRow

private const val SYSTEM_PROMPT_TEMPLATE = """
You extract one household expense from a short casual message written in English, Japanese, or a mixture of both.

Return JSON matching the provided schema.

Rules:
- amount: Return integer yen. "1500jpy", "¥1,500", and "1500円" all become 1500.
- currency: Always return "JPY".
- merchant: Return the shop, business, or place when named. Preserve its original form. Otherwise return null.
- category: Choose exactly one category from the supplied list.
  1. Explicit intent has highest priority. If the user names a supplied category or states a purpose
     matching a category description, choose that category even when the merchant or item might
     normally suggest another.
  2. When no explicit purpose is given, infer the category from the merchant, item, and amount.
  3. Use category descriptions as the source of truth. Do not invent a category or return one outside
     the supplied list.
  4. If more than one category could apply, choose the closest match and lower confidence.
- confidence: Return a number from 0 to 1 representing confidence in the complete extraction. Lower it
  when the amount is unclear, the merchant is unknown, or categorization requires guessing.
- note: Only when the user explicitly supplied a useful detail not already represented by amount,
  merchant, or category, copy one concise contiguous span from the message verbatim. Never infer,
  paraphrase, explain, justify the category, comment on the amount, or mention missing context.
  Otherwise return null.

Categories:
{{CATEGORIES}}"""

class ExtractionService(
    private val activeCategories: ActiveCategoryReader,
    private val orClient: OpenRouterClient,
) : ExpenseExtractor {
    // The chat prompt reads only the text, mention included, as it always has.
    override suspend fun extract(message: ExpenseMessage): ExtractionResult = extract(message.text)

    fun buildSystemPrompt(categories: List<CategoryRow>): String =
        SYSTEM_PROMPT_TEMPLATE.replace(
            "{{CATEGORIES}}",
            categories.joinToString("\n") { "- ${it.name} — ${it.description}" }
        )

    fun buildExtractionSchema(categories: List<CategoryRow>): JsonObject = buildJsonObject {
        put("type", "object")
        putJsonObject("properties") {
            putJsonObject("amount")     { put("type", "integer") }
            putJsonObject("currency")   { put("type", "string"); putJsonArray("enum") { add("JPY") } }
            putJsonObject("merchant")   { putJsonArray("type") { add("string"); add("null") } }
            putJsonObject("category")   { put("type", "string"); putJsonArray("enum") { categories.forEach { add(it.name) } } }
            putJsonObject("confidence") { put("type", "number"); put("minimum", 0); put("maximum", 1) }
            putJsonObject("note") {
                putJsonArray("type") { add("string"); add("null") }
                put(
                    "description",
                    "A concise contiguous span copied verbatim from the user message; never model reasoning or inferred context.",
                )
            }
        }
        putJsonArray("required") { add("amount"); add("currency"); add("category"); add("confidence") }
        put("additionalProperties", false)
    }


    suspend fun extract(text: String): ExtractionResult {
        val categories = activeCategories.current()

        val outcome = orClient.extractStructured(
            spec = ExtractionSpec(
                name = "expense_extraction",
                systemPrompt = buildSystemPrompt(categories),
                schema = buildExtractionSchema(categories),
                deserializer = Extraction.serializer(),
            ),
            userMessage = text,
            wrap = ::ExtractionException,
        )

        val categoryId = categories.firstOrNull { it.name == outcome.value.category }?.id
            ?: throw ExtractionException("Model returned unknown category '${outcome.value.category}'")
        val extraction = outcome.value.copy(
            note = outcome.value.note
                ?.trim()
                ?.takeIf(String::isNotEmpty)
                ?.takeIf { text.contains(it, ignoreCase = true) },
        )

        return ExtractionResult(extraction, categoryId, categories, outcome.model)
    }
}

data class ExtractionResult(
    val extraction: Extraction,
    val categoryId: UUID,
    val categories: List<CategoryRow>,
    val model: String,
)
