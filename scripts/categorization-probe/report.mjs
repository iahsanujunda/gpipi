#!/usr/bin/env node
// Summarizes a probe run: accuracy, top-2, confidence bands, latency, cost, and which
// messages each variant fixed or broke compared with the baseline variant.
//
//   node report.mjs runs/<run> [--baseline <variant-id>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRODUCTION_LOG = 'production-log';

export function summarizeRun(runDir, { baseline } = {}) {
  const meta = JSON.parse(readFileSync(join(runDir, 'meta.json'), 'utf8'));
  const dataset = JSON.parse(readFileSync(join(HERE, meta.dataset), 'utf8'));
  const receivedAt = new Map(dataset.items.map((i) => [i.id, i.received_at]));
  // Older messages were labeled before some categories existed, so also report the
  // slice where every current category was available to the user.
  const cutoff = dataset.categories.map((c) => c.created_at).sort().at(-1);
  const recent = (r) => receivedAt.get(r.id) >= cutoff;

  const results = new Map([[PRODUCTION_LOG, productionLog(dataset)]]);
  for (const v of meta.variants) {
    const file = join(runDir, `${v.id}.jsonl`);
    if (existsSync(file)) results.set(v.id, latestPerMessage(file));
  }
  const baseId = baseline ?? meta.variants.find((v) => results.has(v.id))?.id ?? PRODUCTION_LOG;
  const baseCorrect = new Map(results.get(baseId).filter((r) => r.ok && r.correct != null).map((r) => [r.id, r.correct]));

  const rows = [...results].map(([id, records]) => {
    const ok = records.filter((r) => r.ok);
    // Extraction-only variants predict no category, so they have no category score.
    const scored = ok.filter((r) => r.correct != null);
    const withTop2 = scored.filter((r) => r.top2);
    const withAmount = ok.filter((r) => 'amount_pred' in r);
    const withMerchant = ok.filter((r) => 'merchant_pred' in r);
    const latencies = ok.map((r) => r.latency_ms).filter((x) => x != null).sort((a, b) => a - b);
    const costs = ok.map((r) => r.cost).filter((x) => x != null);
    const compared = scored.filter((r) => baseCorrect.has(r.id));
    return [
      id,
      `${ok.length}${records.length > ok.length ? ` (${records.length - ok.length} err)` : ''}`,
      pct(scored, (r) => r.correct),
      pct(scored.filter(recent), (r) => r.correct),
      withTop2.length ? pct(withTop2, (r) => r.top2.includes(r.final)) : '–',
      band(scored, (c) => c >= 0.85),
      band(scored, (c) => c < 0.5),
      withAmount.length ? pct(withAmount, amountOk) : '–',
      withMerchant.length ? pct(withMerchant, merchantSame) : '–',
      latencies.length ? `${quantile(latencies, 0.5)} / ${quantile(latencies, 0.95)}` : '–',
      costs.length ? `$${((sum(costs) / costs.length) * 1000).toFixed(3)}` : '–',
      ok.some((r) => r.reasoning_tokens != null) ? Math.round(avg(ok.map((r) => r.reasoning_tokens ?? 0))) : '–',
      id === baseId ? 'baseline'
        : compared.length ? `+${compared.filter((r) => r.correct && !baseCorrect.get(r.id)).length} / −${compared.filter((r) => !r.correct && baseCorrect.get(r.id)).length}`
        : '–',
    ];
  });

  const header = ['variant', 'n', 'correct', `correct since ${cutoff}`, 'top-2 correct', 'correct when conf ≥0.85 (n)',
    'correct when conf <0.5 (n)', 'amount ok', 'merchant same as prod', 'latency p50 / p95 ms', 'cost per 1k',
    'avg reasoning tokens', `fixed / broke vs ${baseId}`];
  const lines = [
    `# Categorization probe — ${dataset.items.length} confirmed messages exported ${dataset.exported_at}`,
    '',
    table(header, rows),
    '',
    ...noteSection(results, dataset),
    ...pipelineSection(results),
    '## Most common mistakes (predicted → confirmed)',
    '',
    ...[...results].map(([id, records]) => `- **${id}**: ${topConfusions(records)}`),
    '',
  ];
  const markdown = lines.join('\n');
  writeFileSync(join(runDir, 'summary.md'), markdown);
  return markdown;
}

// What production actually predicted at the time, straight from categorization_event.
function productionLog(dataset) {
  return dataset.items.map((i) => ({
    id: i.id, ok: true, predicted: i.predicted, final: i.final, correct: i.predicted === i.final,
    confidence: i.confidence == null ? null : Number(i.confidence),
  }));
}

// A resumed run can hold a failed attempt and a later success for the same message.
function latestPerMessage(file) {
  const byId = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const r = JSON.parse(line);
    if (r.ok || !byId.get(r.id)?.ok) byId.set(r.id, r);
  }
  return [...byId.values()];
}

// A pipeline produces what production's one chat call does: category from one variant,
// amount/merchant/note from another (or the same). Its two calls run in parallel, so
// latency is the slower one and cost is the sum.
function pipelineSection(results) {
  const file = join(HERE, 'pipelines.json');
  if (!existsSync(file)) return [];
  const rows = JSON.parse(readFileSync(file, 'utf8')).flatMap((p) => {
    const parts = [...new Set([p.category, p.extract])];
    if (!parts.every((id) => results.has(id))) return [];
    const byPart = parts.map((id) => new Map(results.get(id).filter((r) => r.ok).map((r) => [r.id, r])));
    const ids = [...byPart[0].keys()].filter((id) => byPart.every((m) => m.has(id)));
    if (!ids.length) return [];
    const category = ids.map((id) => byPart[0].get(id));
    const extract = ids.map((id) => byPart.at(-1).get(id));
    const costs = ids.map((id) => sum(byPart.map((m) => m.get(id).cost ?? 0)));
    const latencies = ids.map((id) => Math.max(...byPart.map((m) => m.get(id).latency_ms ?? 0))).sort((a, b) => a - b);
    const correct = category.filter((r) => r.correct).length;
    return [[
      p.id, ids.length, pct(category, (r) => r.correct), pct(extract, amountOk),
      pct(extract.filter((r) => 'merchant_pred' in r), merchantSame),
      `${quantile(latencies, 0.5)} / ${quantile(latencies, 0.95)}`,
      `$${((sum(costs) / ids.length) * 1000).toFixed(3)}`,
      correct ? `$${((sum(costs) / correct) * 1000).toFixed(3)}` : '–',
    ]];
  });
  if (!rows.length) return [];
  return [
    '## Pipelines (same output as one production call)',
    '',
    table(['pipeline', 'n', 'category correct', 'amount ok', 'merchant same as prod', 'latency p50 / p95 ms',
      'cost per 1k messages', 'cost per 1k correct categories'], rows),
    '',
  ];
}

// Production's notes are the old model's unconfirmed guess, and it filled one in only
// sometimes, so "matches" and "where production had none" describe agreement, not accuracy.
function noteSection(results, dataset) {
  const prodNote = new Map(dataset.items.map((i) => [i.id, i.note ?? null]));
  const norm = (s) => (s ?? '').trim().toLowerCase();
  const words = (s) => new Set(norm(s).split(/\s+/).filter(Boolean));
  const rows = [...results].flatMap(([id, records]) => {
    const ok = records.filter((r) => r.ok && 'note_pred' in r);
    if (!ok.length) return [];
    const withProd = ok.filter((r) => prodNote.get(r.id));
    const withoutProd = ok.filter((r) => !prodNote.get(r.id));
    const overlaps = (r) => r.note_pred && [...words(r.note_pred)].some((w) => words(prodNote.get(r.id)).has(w));
    return [[
      id,
      `${ok.filter((r) => r.note_pred).length} (${pct(ok, (r) => r.note_pred)})`,
      `${withProd.filter((r) => norm(r.note_pred) === norm(prodNote.get(r.id))).length} / ${withProd.filter(overlaps).length} of ${withProd.length}`,
      `${withoutProd.filter((r) => r.note_pred).length} of ${withoutProd.length}`,
      ok.filter((r) => r.note_pred && norm(r.note_pred) === norm(r.merchant_pred)).length,
    ]];
  });
  if (!rows.length) return [];
  return [
    '## Notes',
    '',
    table(['variant', 'notes filled', 'same as production note: exact / shares a word', 'notes where production had none',
      'note repeats the merchant'], rows),
    '',
  ];
}

function amountOk(r) {
  return r.amount_pred === r.amount_true;
}

// Production's merchant is the old model's guess, not a confirmed label: this is agreement only.
function merchantSame(r) {
  const norm = (s) => (s ?? '').trim().toLowerCase();
  return norm(r.merchant_pred) === norm(r.merchant_prod);
}

function topConfusions(records) {
  const counts = new Map();
  for (const r of records.filter((x) => x.ok && x.correct === false)) {
    const key = `${r.predicted} → ${r.final}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k} ×${n}`).join(', ') || 'none';
}

function band(records, inBand) {
  const hits = records.filter((r) => r.confidence != null && inBand(Number(r.confidence)));
  return hits.length ? `${pct(hits, (r) => r.correct)} (${hits.length})` : '–';
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const avg = (xs) => (xs.length ? sum(xs) / xs.length : 0);
const quantile = (sorted, q) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);
const pct = (xs, pred) => (xs.length ? `${((100 * xs.filter(pred).length) / xs.length).toFixed(1)}%` : '–');

function table(header, rows) {
  return [header, header.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { baseline: { type: 'string' } } });
  if (!positionals[0]) throw new Error('Usage: node report.mjs runs/<run> [--baseline <variant-id>]');
  console.log(summarizeRun(resolve(positionals[0]), { baseline: values.baseline }));
}
