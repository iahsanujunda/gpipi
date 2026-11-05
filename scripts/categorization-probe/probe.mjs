#!/usr/bin/env node
// Replays confirmed Slack expenses against categorization variants and records every
// prediction, so models, prompts, context, reasoning, and temperature can be compared
// on the same labeled messages. See README.md.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { summarizeRun } from './report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DECISIONS_URL = 'https://openrouter.ai/api/alpha/decisions';
const EXTRACTIONS_URL = 'https://openrouter.ai/api/alpha/extractions';
const EXTRACTION_SERVICE = join(HERE, '../../ktor/src/main/kotlin/me/gpipi/extraction/ExtractionService.kt');
const MAX_ATTEMPTS = 4;
// The note question as first written; a variant's `noteQuestion` overrides any of these fields.
const NOTE_DEFAULTS = {
  instructions: 'Which words in the message are a useful extra detail that is not the amount, the shop, or the budget category?',
  option: 'The words "{span}"',
  none: 'There is no such detail.',
};
const JST = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tokyo', weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false,
});

const DEFAULT_INSTRUCTIONS = 'Which household budget category should this expense be recorded under?';
const DEFAULT_CONTEXT_INSTRUCTIONS =
  `${DEFAULT_INSTRUCTIONS} Use the sender, the time it was sent, and the sender's past confirmed ` +
  'expenses as evidence; when a past expense closely matches, prefer its category unless the message ' +
  'states a different purpose.';

const { values: args } = parseArgs({
  options: {
    variants: { type: 'string', default: 'variants.json' },
    only: { type: 'string' },
    dataset: { type: 'string', default: 'data/dataset.json' },
    run: { type: 'string' },
    limit: { type: 'string' },
    concurrency: { type: 'string', default: '8' },
    'dry-run': { type: 'boolean', default: false },
    item: { type: 'string' },
  },
});

const envFile = join(HERE, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
// Fall back to the backend's key so it lives in one place.
const ktorEnvFile = join(HERE, '../../ktor/.env');
if (!process.env.OPENROUTER_API_KEY && existsSync(ktorEnvFile)) {
  process.env.OPENROUTER_API_KEY = parseEnv(readFileSync(ktorEnvFile, 'utf8')).OPENROUTER_API_KEY ?? '';
}

const dataset = JSON.parse(readFileSync(join(HERE, args.dataset), 'utf8'));
const items = args.limit ? dataset.items.slice(-Number(args.limit)) : dataset.items;
const only = args.only?.split(',');
const variants = JSON.parse(readFileSync(join(HERE, args.variants), 'utf8'))
  .filter((v) => !only || only.includes(v.id));
if (variants.length === 0) throw new Error(`No variants match --only ${args.only}`);

// Words in category names ("weekend", "eat", "groceries"...): a note made only of these says
// nothing the category doesn't.
const CATEGORY_WORDS = new Set(dataset.categories.flatMap((c) => c.name.toLowerCase().split(/\s+/)));

const senders = Object.fromEntries(
  (process.env.PROBE_SENDERS ?? '').split(';').filter(Boolean).map((pair) => pair.split('=').map((s) => s.trim())),
);

checkPromptParity();

if (args['dry-run']) {
  // By default the latest message: it has the most history, so it shows the largest request.
  const sample = args.item ? dataset.items.find((i) => i.id === args.item) : dataset.items.at(-1);
  if (!sample) throw new Error(`No message with id ${args.item}`);
  for (const v of variants) {
    const { url, body } = buildRequest(v, sample);
    console.log(`\n=== ${v.id} → ${url}\n${JSON.stringify(body, null, 2)}`);
  }
  process.exit(0);
}

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey || apiKey.length < 20) {
  throw new Error('Set a real OPENROUTER_API_KEY in scripts/categorization-probe/.env');
}

const runName = args.run ?? new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const runDir = join(HERE, 'runs', runName);
mkdirSync(runDir, { recursive: true });
writeRunMeta();

const tasks = [];
for (const v of variants) {
  const done = completedIds(v.id);
  for (const item of items) if (!done.has(item.id)) tasks.push({ v, item });
}
console.log(`Run ${runName}: ${tasks.length} calls across ${variants.length} variants (${items.length} messages each)`);

let finished = 0;
await pool(tasks, Number(args.concurrency), async ({ v, item }) => {
  const record = await classify(v, item);
  appendFileSync(join(runDir, `${v.id}.jsonl`), `${JSON.stringify(record)}\n`);
  if (++finished % 50 === 0 || finished === tasks.length) console.log(`  ${finished}/${tasks.length}`);
});

const summary = summarizeRun(runDir);
console.log(`\n${summary}`);
console.log(`Saved to ${relative(process.cwd(), join(runDir, 'summary.md'))}`);

// --- requests ---------------------------------------------------------------

function buildRequest(v, item) {
  const categories = categoriesFor(v);
  if (v.kind === 'chat') return chatRequest(v, item, categories);
  if (v.kind === 'decisions') return decisionsRequest(v, item, categories);
  if (v.kind === 'extractions') return extractionsRequest(v, item);
  throw new Error(`Variant ${v.id} has unknown kind '${v.kind}'`);
}

// Mirrors ExtractionService + OpenRouterClient so the prod variant matches production.
// `categorize: false` drops the category so the call only extracts amount, merchant, and note,
// the half a decision model can't do.
function chatRequest(v, item, categories) {
  const categorize = v.categorize !== false;
  const system = readFileSync(join(HERE, 'prompts', `${v.prompt ?? 'prod'}.txt`), 'utf8')
    .replace('{{CATEGORIES}}', categories.map((c) => `- ${c.name} — ${c.description}`).join('\n'));
  const user = v.context || v.history ? contextMessage(v, item) : item.text;
  return {
    url: CHAT_URL,
    body: {
      model: v.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'expense_extraction', strict: true, schema: extractionSchema(categories, categorize) },
      },
      provider: { require_parameters: true },
      plugins: [{ id: 'response-healing' }],
      ...v.params,
    },
  };
}

function extractionSchema(categories, categorize) {
  return {
    type: 'object',
    properties: {
      amount: { type: 'integer' },
      currency: { type: 'string', enum: ['JPY'] },
      merchant: { type: ['string', 'null'] },
      ...(categorize && {
        category: { type: 'string', enum: categories.map((c) => c.name) },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
      }),
      note: {
        type: ['string', 'null'],
        description: 'A concise contiguous span copied verbatim from the user message; never model reasoning or inferred context.',
      },
    },
    required: categorize ? ['amount', 'currency', 'category', 'confidence'] : ['amount', 'currency'],
    additionalProperties: false,
  };
}

// Extraction models fill typed fields; the variant's `fields` is sent as-is.
function extractionsRequest(v, item) {
  return {
    url: EXTRACTIONS_URL,
    body: { model: v.model, state: messageBody(item.text), fields: v.fields, ...v.params },
  };
}

function contextMessage(v, item) {
  const lines = [];
  if (v.context) {
    lines.push(`Sender: ${senderName(item.sender)}`, `Sent: ${sentAt(item.received_at)} (Japan time)`);
  }
  const past = pastExpenses(item, v.history);
  if (past.length) {
    lines.push('Past expenses confirmed by this sender, oldest first:');
    for (const p of past) lines.push(`- "${p.message}" → ${p.category}`);
  }
  lines.push(`Message: ${messageBody(item.text)}`);
  return lines.join('\n');
}

function decisionsRequest(v, item, categories) {
  const state = { message: messageBody(item.text) };
  if (v.context) {
    state.sender = senderName(item.sender);
    state.sent_at = `${sentAt(item.received_at)} (Japan time)`;
  }
  const past = pastExpenses(item, v.history);
  if (past.length) state.past_expenses_by_this_sender = past;
  const instructions = v.instructions ?? (v.context || v.history ? DEFAULT_CONTEXT_INSTRUCTIONS : DEFAULT_INSTRUCTIONS);
  const candidates = v.extract ? extractionCandidates(state.message) : null;
  return {
    url: DECISIONS_URL,
    candidates,
    body: {
      model: v.model,
      state,
      questions: {
        category: {
          type: 'choice',
          instructions,
          criteria: Object.fromEntries(categories.map((c) => [c.name, c.description])),
        },
        ...(candidates && extractionQuestions(candidates, v.noteQuestion)),
      },
      ...v.params,
    },
  };
}

// Jev Lab's extraction pattern: code proposes candidates found in the text and the model
// picks one, so it can't invent a value. A field with one amount needs no question.
function extractionCandidates(message) {
  const isAmount = (word) => /^[¥]?\d[\d,]*(円|jpy|yen)?$/i.test(word);
  const amounts = [...new Set((message.match(/\d[\d,]*/g) ?? []).map((n) => n.replace(/,/g, '')))];
  // Spans never cross an amount, so every candidate is verbatim text from the message.
  const spans = new Set();
  const segments = [[]];
  for (const word of message.split(/\s+/).filter(Boolean)) {
    if (isAmount(word)) segments.push([]);
    else segments.at(-1).push(word);
  }
  for (const words of segments) {
    for (let i = 0; i < words.length; i++) {
      for (let n = 1; n <= 3 && i + n <= words.length; n++) spans.add(words.slice(i, i + n).join(' '));
    }
  }
  return { amounts, spans: [...spans] };
}

function extractionQuestions({ amounts, spans }, noteConfig = {}) {
  const note = { ...NOTE_DEFAULTS, ...noteConfig };
  const questions = {};
  if (amounts.length > 1) {
    questions.amount = {
      type: 'choice',
      instructions: 'Which number in the message is the amount paid, in yen?',
      criteria: Object.fromEntries(amounts.map((a) => [a, `The number ${a}`])),
    };
  }
  if (spans.length) {
    const options = (none) => ({ ...Object.fromEntries(spans.map((s) => [s, `The words "${s}"`])), none });
    questions.merchant = {
      type: 'choice',
      instructions: 'Which words in the message name the shop, business, or place where the money was spent?',
      criteria: options('No shop, business, or place is named.'),
    };
    questions.note = {
      type: 'choice',
      instructions: note.instructions,
      criteria: { ...Object.fromEntries(spans.map((s) => [s, note.option.replace('{span}', s)])), none: note.none },
    };
    // A choice always returns its top option; a yes/no gate gives a probability to threshold.
    if (note.gate) questions.note_gate = { type: 'noul', instructions: note.gate.instructions };
  }
  return questions;
}

// 'db' uses the exported descriptions; any other name overlays descriptions/<name>.json.
function categoriesFor(v) {
  const base = dataset.categories.map(({ name, description }) => ({ name, description }));
  if (!v.descriptions || v.descriptions === 'db') return base;
  const overrides = JSON.parse(readFileSync(join(HERE, 'descriptions', `${v.descriptions}.json`), 'utf8'));
  const unknown = Object.keys(overrides).filter((name) => !base.some((c) => c.name === name));
  if (unknown.length) throw new Error(`descriptions/${v.descriptions}.json names unknown categories: ${unknown}`);
  return base.map((c) => ({ ...c, description: overrides[c.name] ?? c.description }));
}

// Only messages confirmed before this one, so history never leaks the answer.
function pastExpenses(item, limit) {
  if (!limit) return [];
  return dataset.items
    .filter((p) => p.sender === item.sender && p.received_at < item.received_at)
    .slice(-limit)
    .map((p) => ({ message: messageBody(p.text), category: p.final }));
}

// SlackMessage.body: the text after the bot mention.
function messageBody(text) {
  const i = text.indexOf('>');
  return (i === -1 ? text : text.slice(i + 1)).trim();
}

function senderName(id) {
  return senders[id] ?? 'unknown';
}

function sentAt(iso) {
  const parts = Object.fromEntries(JST.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.hour}:${parts.minute}`;
}

// --- calls --------------------------------------------------------------------

async function classify(v, item) {
  const base = { id: item.id, variant: v.id, final: item.final, amount_true: item.amount, merchant_prod: item.merchant };
  try {
    const { url, body, candidates } = buildRequest(v, item);
    const { json, latencyMs } = await post(url, body);
    const parse = { chat: parseChat, decisions: parseDecision, extractions: parseExtraction }[v.kind];
    const parsed = parse(json, candidates, v);
    // ExtractionService keeps a chat note only when it is copied from the message.
    if (v.kind === 'chat' && parsed.note_pred && !item.text.toLowerCase().includes(parsed.note_pred.toLowerCase())) {
      parsed.note_pred = null;
    }
    return {
      ...base, ok: true, ...parsed,
      correct: parsed.predicted == null ? null : parsed.predicted === item.final,
      latency_ms: latencyMs,
      served_model: json.model ?? null, provider: json.provider ?? null,
    };
  } catch (err) {
    return { ...base, ok: false, error: String(err.message ?? err).slice(0, 500) };
  }
}

function parseChat(json) {
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error(`No content: ${JSON.stringify(json).slice(0, 300)}`);
  const out = JSON.parse(content);
  const usage = json.usage ?? {};
  return {
    predicted: out.category ?? null,
    confidence: out.confidence ?? null,
    amount_pred: out.amount ?? null,
    merchant_pred: out.merchant ?? null,
    note_pred: out.note?.trim() || null,
    cost: usage.cost ?? null,
    prompt_tokens: usage.prompt_tokens ?? null,
    completion_tokens: usage.completion_tokens ?? null,
    reasoning_tokens: usage.completion_tokens_details?.reasoning_tokens ?? 0,
  };
}

function parseDecision(json, candidates, v) {
  const answer = json.answers?.category;
  if (!answer?.choice) throw new Error(`No choice: ${JSON.stringify(json).slice(0, 300)}`);
  const ranked = Object.entries(answer.probabilities ?? {}).sort((a, b) => b[1] - a[1]);
  const span = (field) => {
    const choice = json.answers[field]?.choice;
    return choice == null || choice === 'none' ? null : choice;
  };
  const merchant = candidates && span('merchant');
  const noteChoice = candidates && span('note');
  const noteGate = json.answers.note_gate?.noul ?? null;
  const note = keepNote(noteChoice, noteGate, merchant, v.noteQuestion);
  // Without a shop, the merchant question tends to pick the item words; the note owns them.
  const clash = v.noteQuestion?.noteOverMerchant && note && note.toLowerCase() === merchant?.toLowerCase();
  return {
    predicted: answer.choice,
    confidence: answer.confidence ?? null,
    top2: ranked.slice(0, 2).map(([name]) => name),
    probabilities: answer.probabilities ?? null,
    ...(candidates && {
      amount_pred: Number(json.answers.amount?.choice ?? candidates.amounts[0] ?? NaN) || null,
      merchant_pred: clash ? null : merchant,
      note_pred: note,
      // Raw answers, so gate thresholds and cleanup rules can be re-scored without new calls.
      merchant_choice: merchant,
      note_choice: noteChoice,
      note_gate: noteGate,
    }),
    cost: json.usage?.cost ?? null,
    prompt_tokens: json.usage?.input_tokens ?? null,
  };
}

// Applies a variant's note rules: `gate.threshold` on the yes/no gate, `dropIfMerchant`, and
// `dropCategoryWords`. `noteOverMerchant` is applied by the caller, since it changes the merchant.
function keepNote(note, gate, merchant, config = {}) {
  if (!note) return null;
  if (config.gate && (gate ?? 0) < config.gate.threshold) return null;
  if (config.dropIfMerchant && note.toLowerCase() === merchant?.toLowerCase()) return null;
  if (config.dropCategoryWords && note.toLowerCase().split(/\s+/).every((w) => CATEGORY_WORDS.has(w))) return null;
  return note;
}

// Text-only extraction models return the amount as written ("1,500円"), so keep its digits.
function parseExtraction(json) {
  const answers = json.answers;
  if (!answers) throw new Error(`No answers: ${JSON.stringify(json).slice(0, 300)}`);
  const amount = answers.amount?.value;
  const digits = typeof amount === 'string' ? amount.replace(/[^\d]/g, '') : null;
  return {
    predicted: null,
    amount_pred: typeof amount === 'number' ? Math.round(amount) : digits ? Number(digits) : null,
    merchant_pred: answers.merchant?.value ?? null,
    cost: json.usage?.cost ?? null,
    prompt_tokens: json.usage?.input_tokens ?? null,
  };
}

async function post(url, body) {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    let res;
    let text;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      });
      text = await res.text();
    } catch (err) {
      if (attempt >= MAX_ATTEMPTS) throw err;
      await sleep(backoff(attempt));
      continue;
    }
    if (res.ok) return { json: JSON.parse(text), latencyMs: Date.now() - started };
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= MAX_ATTEMPTS) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    const retryAfterMs = Number(res.headers.get('retry-after')) * 1000;
    await sleep(retryAfterMs > 0 ? retryAfterMs : backoff(attempt));
  }
}

function backoff(attempt) {
  return Math.min(30_000, 1000 * 2 ** attempt) + Math.random() * 1000;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pool(list, concurrency, worker) {
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < list.length) await worker(list[next++]);
  }));
}

// --- run bookkeeping -------------------------------------------------------------

// Re-running with --run <name> retries failures and skips messages already answered.
function completedIds(variantId) {
  const file = join(runDir, `${variantId}.jsonl`);
  if (!existsSync(file)) return new Set();
  return new Set(readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter((r) => r.ok).map((r) => r.id));
}

function writeRunMeta() {
  const file = join(runDir, 'meta.json');
  const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { variants: [] };
  const merged = [...previous.variants.filter((p) => !variants.some((v) => v.id === p.id)), ...variants];
  writeFileSync(file, JSON.stringify({ dataset: args.dataset, exported_at: dataset.exported_at, variants: merged }, null, 2));
}

function checkPromptParity() {
  if (!existsSync(EXTRACTION_SERVICE)) return;
  const source = readFileSync(EXTRACTION_SERVICE, 'utf8').match(/SYSTEM_PROMPT_TEMPLATE = """([\s\S]*?)"""/)?.[1];
  const prod = readFileSync(join(HERE, 'prompts', 'prod.txt'), 'utf8');
  if (source !== undefined && source !== prod) {
    console.warn('Warning: prompts/prod.txt no longer matches ExtractionService.kt; the prod variant is not production.');
  }
}
