# Categorization probe

Replays confirmed Slack expenses against different ways of picking the budget category,
so a new model, prompt, reasoning level, or temperature can be compared with production
on the same labeled messages before any app code changes.

The label for each message is the category the user confirmed on the Slack card
(`categorization_event.final_category_id`). Production's own prediction at the time is
reported as the `production-log` row.

## Setup

Node 24, no dependencies.

```sh
cp .env.example .env   # Slack id → name map; the key falls back to ktor/.env
psql "$PROBE_DATABASE_URL" -At -f export.sql > data/dataset.json
```

`PROBE_DATABASE_URL` is a `postgres://` URL for the production database (the JDBC URL in
`ktor/.env` points at the local stack). `data/`, `runs/`, and `.env` are gitignored
because they hold real household messages and this repo is public.

## Run

```sh
node probe.mjs --dry-run --only ds-prod           # print the request, no API calls
node probe.mjs --dry-run --only ds-prod --item <id>  # ...for one message (ids are in data/dataset.json)
node probe.mjs                                     # every variant in variants.json
node probe.mjs --only jev-base,pplx-base --limit 20
node probe.mjs --run 2026-11-05-baseline           # resume: retries failures, skips answered messages
node report.mjs runs/<run> --baseline ds-prod      # re-print a run's summary
```

Each run writes `runs/<run>/<variant>.jsonl` (one record per message) and `summary.md`.

## Variants

`variants.json` holds one entry per configuration:

| Field | Meaning |
| --- | --- |
| `id` | Name used for output files and the report. |
| `kind` | `chat` (OpenRouter chat completions, full extraction like production), `decisions` (OpenRouter Decisions / System One `choice` question, category only), or `extractions` (OpenRouter Extractions, amount/merchant/note only). |
| `categorize` | Chat only. `false` drops the category from the schema so the call only extracts; use with `prompt: "extract-only"`. |
| `fields` | Extractions only. Sent as-is; see the Extractions guide for field types. |
| `model` | OpenRouter model id. List decision models with `curl 'https://openrouter.ai/api/v1/models?output_modalities=decisions'`. |
| `prompt` | Chat only. A file in `prompts/`. `prod.txt` is copied from `ExtractionService.kt`; the probe warns if they drift apart. |
| `descriptions` | `db` for the exported category descriptions, or a file in `descriptions/` that overrides some of them. |
| `context` | Send the sender's name and the time sent (Japan time). |
| `history` | Send up to this many of the sender's earlier confirmed messages with their categories. Only messages before the one being classified are used. |
| `instructions` | Decisions only. Overrides the default question text. |
| `extract` | Decisions only. Also asks for amount, merchant, and note in the same request: the probe finds candidate numbers and word spans in the message and the model picks one (or "none"), as in Jev Lab's extraction demo. |
| `noteQuestion` | Decisions with `extract` only. Rewords the note question (`instructions`, `option` with `{span}`, `none`) and adds cleanup: `gate` (`instructions`, `threshold`) asks a yes/no question and keeps the note only at or above the threshold; `dropIfMerchant` drops a note equal to the merchant; `dropCategoryWords` drops a note made only of words from category names; `noteOverMerchant` keeps such a note and clears the merchant instead. The raw `note_choice`, `note_gate`, and `merchant_choice` are recorded so rules can be re-scored offline. |
| `params` | Merged into the request body as-is: `temperature`, `reasoning`, `provider`, and so on. |
| `note` | Free text for humans. |

To try something new, add a variant (and a prompt or description file if needed) and run
it with `--only <id>`.

## Pipelines

Decision models only pick the category, so on their own they don't produce what production's
one chat call does. `pipelines.json` pairs a `category` variant with an `extract` variant
(the same id for a one-call chat variant). The report then shows each pipeline's category
accuracy, amount accuracy, cost (sum of both calls), and latency (the slower call, since the two
can run in parallel). Both variants must be in the same run.

Mercury Decide can't be tested while the OpenRouter account's allowed-providers setting
excludes Inception.

## Reading the results

- `correct` is the share of messages where the variant picked the confirmed category; one
  minus that is the share the user would have had to correct.
- `top-2 correct` (decision models) shows how often the right category is among the two most
  likely, which matters if the Slack card offers a second choice.
- `merchant same as prod` compares with the merchant production stored, which is the old model's
  guess, not something the user confirmed. Read it as agreement, not accuracy.
- `fixed / broke` counts messages that flipped from wrong to right, or right to wrong,
  compared with the baseline. A useful change fixes many and breaks few.
- With about 180 messages, differences under roughly 7 points can be noise.
- A description file drafted after reading these same corrections makes its variants look
  better than they will on future messages. The `history` setting doesn't have that problem.
- Chat models can vary between runs even at temperature 0; repeat a run before trusting a
  small difference.
