# Household Assistant — Credit Card Support

_Knowing which card purchases are already funded · Ktor · Exposed/Postgres (pgen-generated) · Flyway · React_

---

## Document role

> This file specifies credit card funding marks as a planned feature. Nothing described here is implemented yet. See [architecture.md](architecture.md) for the current whole-system architecture; once this ships, that document becomes the authority for runtime behavior and this one keeps the rationale.

---

## System context

Phase 2 built wallets as application projections: an account is a bucket whose balance is derived from recorded activity, with no bank connection. That model is sufficient for cash-like accounts, where spending and settlement happen at the same moment.

A Japanese credit card breaks that assumption in a specific way, and the break is about **timing**, not about money.

In Indonesia, a card holder can pay a charge early by transferring to the issuer's bank code plus the card number. Money leaves the moment the purchase is decided. Budget discipline, credit history, and card points all coexist because the cash side is settled immediately and only deliberate large purchases are split into explicit installments.

Japanese cards issued to this household have no early-payment channel. A purchase waits for a closing date (締め日), appears on a statement, and is auto-debited (口座振替) from a designated bank account on a payment date (支払日). A purchase made just after a closing date is billed the following month and debited the month after that — **two months after the purchase**.

The designated bank account is also the household's regular budgeting account. So money owed to the card is co-mingled with money committed to everything else, and the household loses track of which purchases it has already put money aside for.

### The concrete failure this removes

Card purchases are recorded through the ordinary Slack flow into an existing wallet, under an existing budget line named for card spending — subscription charges like Supabase and OpenRouter, plus occasional irregular ones.

When the AUG26 statement bills a JUN26 OpenRouter charge, answering *"did I already put money aside for this?"* currently means opening the bank app, scrolling to a transfer statement from two months ago, and matching an amount by eye. The alternative is memory.

The feature replaces that with a recorded mark and a date.

---

## Reference: Two Clocks, One Iteration Each

Card spending has two independent state axes, and conflating them produces a design that cannot answer either question.

| Axis | Driven by | States | Question answered |
|---|---|---|---|
| **Funding** | The household | not set aside → set aside | "Have I put money aside for this purchase?" |
| **Billing** | The issuer | unbilled → billed → debited | "How much leaves the bank on the 10th?" |

**Both axes are modelled, one iteration each.** Iteration 1 builds funding, which is the household's stated problem and stands alone. Iteration 2 builds billing, which is what makes a published statement reconcilable.

They are separated because funding is useful without billing — knowing which purchases are covered does not require knowing when they will be charged — while billing without funding would answer a question nobody asked. Neither axis is a prerequisite for the other's schema; iteration 2 adds tables and reads iteration 1's, but changes none of them.

---

## Reference: The App Is a Pointer, Not a Source of Truth

The requirement, in the household's own framing: *"I don't mind still checking the bank statement for final confirmation, at least the frontend tells me what to look for instead of me relying on my memory."*

That sentence is the design constraint. The app's job is to hand over a purchase, an amount, and a date so the bank statement can be searched directly. It does not claim to know that a transfer happened, does not reconcile against bank data, and has no bank connection to do so with.

This is why the feature is small, and why it can be trusted. A tool that pointed at the right statement line would be useful even if it stored nothing else; a tool that claimed to know the money had moved would be wrong the first time a transfer was recorded and then reversed.

---

## Reference: Two Dates, Not One

A funding mark carries two timestamps that are routinely different, and collapsing them destroys the feature's only useful output.

- **`funded_on`** — the date the purchase became covered in the designated auto-deduction account. Supplied by the member and freely backdated. When coverage required a transfer, this is normally the transfer date and becomes the searchable key taken to the bank app.
- **`marked_at`** — when the flag was set in the app. Audit only.

These correlate when a purchase is marked the same day it becomes covered. The motivating case is the opposite: in August, a JUN26 charge is marked after discovering that it was already covered back in June. Recording only "when I clicked" would store August and lose the one date that was needed.

`funded_on` therefore has **no default of today**. The first real use of this feature is backfilling months of history, so a today-default would silently falsify most of the initial data set.

---

## Reference: Funding Marks Do Not Move Money

A funding mark is a checklist entry. It writes no money movement, changes no balance, and is not an input to any balance projection.

This matters because the two are easy to conflate, and conflating them produces double counting. The existing primitives already handle every cash movement involved:

- **Money already present.** Most card charges are regular subscriptions covered by the standing budget arrangement on that wallet. No cash moves in response to the purchase, so there is nothing to record beyond the mark.
- **Money moved for one purchase.** An irregular charge — a rental car paid on the card while the money sits in a wallet held for travel — is a wallet-to-wallet transfer, which `money_movement` already models with both endpoints tracked.
- **The auto-debit itself.** Also an ordinary `money_movement`.

Iteration 1 records no link to a money movement and no funding note. A funding mark answers only whether the purchase is covered and on which date. If transfer matching becomes useful later, that iteration can add the association alongside the matching behavior that uses it.

Two consequences follow, both deliberate:

**The unfunded total is computed from the funding table, never from balances.** It is `sum(expense.amount)` over card-wallet expenses with no funding row. It therefore stays correct regardless of how the household has wired its movements into and out of the card wallet, which is a property worth having in a projection-based ledger with no bank feed to check against.

**Whether one purchase is funded comes directly from its own mark.** If transaction X has an `expense_funding` row, the UI says `Set aside on <funded_on>`; if it has no row, the UI says `Not set aside`. This is the answer to whether that purchase was covered in the designated auto-deduction account. It is a member-recorded assertion and date, not proof of a particular bank transfer.

There is deliberately no lifetime funded-total figure. Such a number would grow forever, include purchases already auto-debited, and look like cash currently reserved even though it is only historical checklist data. Iteration 1 keeps the actionable aggregate — what is not yet set aside — and the per-purchase mark that answers the concrete question.

**A wallet's `balance` keeps its existing meaning and formula.** Card wallets are not special-cased in balance math. The only wallet-kind-dependent change is presentation.

---

## Reference: Statements Are Recorded, Not Derived

This household's card issues on the **20th** and auto-debits on the **27th**, or the nearest earlier business day. That is enough information to derive some things and not others, and the split matters.

**The debit date is derivable. The statement's contents are not.**

Which purchases land on which statement depends on when each *merchant* submits its charge, not on when the purchase was made. That is precisely what produced the household's original complaint — a purchase made today appearing two months later. No closing-date rule can predict it, so a statement's line-up is **recorded when published, never predicted**.

The debit date could be derived, but doing so buys one date field at the cost of a maintained dependency. [`BudgetPeriod.paydayFor`](../ktor/src/main/kotlin/me/gpipi/category/BudgetPeriod.kt) already rolls the household's 25th payday back off weekends, but only weekends — a bank debit also rolls back for 祝日, and Japanese public holidays move annually, including 振替休日 substitutions.

**So `debited_on` is stored as data, entered from the bill where it is printed.** The 27th-minus-weekend rule supplies the form's default value and nothing more. This keeps the app correct when the issuer does something a rule would not have predicted, and it introduces no holiday calendar.

**No billing status is stored anywhere.** A statement is expected-debited when `debited_on` has passed, and an expense is billed when a link to a statement exists. Both are derived, because the app has no bank feed and therefore cannot know that a debit truly settled — storing a status would be storing a claim it cannot verify. This follows the same instinct as phase 5's derived current week: no stored pointer that can fall out of sync.

## Reference: Equal Candidates Bind Oldest First

Two charges can be genuinely indistinguishable. Two concurrent Supabase subscriptions at the same JPY amount — the exchange rate happening to land identically — produce two recorded expenses that differ only by date.

When a statement line could bind to more than one unreconciled expense, **the oldest binds first**.

This is not a cosmetic preference. Linking the newer expense leaves the older one permanently unbilled, so it lingers as an apparently outstanding charge that no future statement will ever claim, and the funded/unfunded picture drifts from reality. Oldest-first also matches the physical likelihood: the charge submitted first is the one billed first.

In iteration 2 reconciliation is manual, so the rule appears as an **ordering guarantee** — candidate expenses are listed oldest first, so the obvious click is the correct one. It becomes an **automation rule** in iteration 3, where the matcher must break amount ties deterministically rather than by whichever row the query happened to return.

## Reference: Why Payment-Method Routing Is Not Part of This

An earlier draft made payment method an explicit per-expense choice, independent of category: category would mean *what was bought* (the budget line) and a new selection would mean *what paid for it*. It is recorded here because the reasoning is what keeps it out.

The design solved a real problem — `category` is simultaneously the classification label and the budget line, so routing card purchases through card-specific categories fragments budgets. "Groceries" spend split across a cash line and a card line leaves neither reflecting true grocery spend, and every category duplicates per card.

**That problem does not exist in this household's actual usage.** Card purchases are software subscriptions and occasional irregular charges, recorded under one budget line named for card spending. They were never inside a grocery-shaped budget line, so there is nothing to fragment. One category pointing at one card wallet is a coherent budget line on its own terms.

Cutting it removes: a second `static_select` on the expense card, a payment-method field in the extraction schema and prompt, a predicted-wallet column on `expense_draft`, and a change to how `ExpenseRepository.insert` resolves `account_id`. None of that is built.

The condition that would revive it is specific: **a card purchase that belongs in an existing non-card budget line.** The first time a grocery run is paid by card and needs to count against the grocery cap, category-as-payment-method stops working and the split becomes necessary. Not before.

---

## Reference: What Already Works Unchanged

Worth recording so a later reader does not rebuild it. A card purchase already flows correctly end to end with no code change:

```
Purchase   expense(category="card spending", account=Card wallet)
           → Card wallet balance falls
           → Bank wallet untouched          (the money has not left yet)
           → the card budget line records the spend

Auto-debit money_movement(... → Card wallet)
           → Card wallet balance returns toward zero
```

The two paths are already independent in the schema: budget spend is summed on `expense.category_id` ([`ExpenseRepository.sumAmount`](../ktor/src/main/kotlin/me/gpipi/expense/ExpenseRepository.kt)), while wallet balances are summed on `expense.account_id` ([`AccountRepository`](../ktor/src/main/kotlin/me/gpipi/account/AccountRepository.kt)). An expense hits its budget once and its wallet once, through different columns.

`expense.account_id` is also already snapshotted per-expense at confirmation rather than read live from the category, so reassigning the category later does not rewrite wallet history. That snapshot rule stays exactly as it is.

**What is missing is only a per-purchase record saying whether and when it became covered.** That is the whole feature.

---

## Iteration Order Rationale

| # | Scope | Why This Order |
|---|-------|----------------|
| 1 | Card wallet kind and per-purchase funding marks | The stated problem: replace memory and two-month-old bank statements with a recorded date. No new ingress, no model, no external format |
| 2 | Statements, reconciliation, and the debit date | Establishes the billing model against one real cycle. Manual entry only, so the link shape meets real installments, duplicates, and unrecorded charges before anything automates it |
| 3 | Statement PDF import | Removes transcription. Deliberately last — see *Deferred* |

**Iteration 2 is a learning iteration and should be treated as one.** Its purpose is as much to discover which reconciliation interactions are worth automating as to deliver the feature: how often a statement contains a charge that was never recorded, whether installments appear at all, which candidate orderings matter in practice. Those are observable only after a full cycle has run through the system, which is why iteration 3's review workflow is deliberately not specified here.

This mirrors the reasoning phase 5 records for Sheet import: *"extraction needs a known target shape, and iteration 1 is what establishes it."*

---

# Iteration 1 — Card Wallets and Funding Marks

Mark card purchases as funded, with the date they became covered, and surface the ones that are not. No statement records, no billing dates, no bank reconciliation.

### 1.1 The surfaces

The mobile interaction, product copy, and state changes are shown in [credit-card-funding-views.svg](mockups/credit-card-funding-views.svg). Board labels and notes outside the phone frames document the design and are not product UI. Shared components and responsive rules remain authoritative for rendering. The existing cash-wallet and money-movement baseline remains in [payday-funding-views.svg](mockups/payday-funding-views.svg).

**Wallet list.** A `CARD` wallet leads with the action number rather than its balance, because a card wallet's balance is a settlement artifact while the unfunded total is a to-do list.

```
JCB card                                     ›
1 budget line

NOT YET SET ASIDE
¥12,300  · 3 purchases

                    [ Move money ]
```

A `CASH` wallet renders exactly as it does today. This is the only reason wallet kind is visible in the list at all.

**Wallet detail.** The existing assigned-budget and transaction sections stay. A `CARD` wallet gains a summary above the transaction list and per-purchase controls inside it.

```
JCB card

Not yet set aside   ¥12,300   (3)

TRANSACTIONS                        [ Set aside 2 selected ]

☑  Rental car                    −¥4,500   18 Jun
☑  Supabase                     −¥3,600   14 Jun
   Transfer in                  +¥30,000   14 Jun
☐  OpenRouter                    −¥4,200   12 Jun
   Anthropic       Set aside on 14 Jun 2026
                                 −¥8,900   09 Jun
```

Money movements are never markable. They remain ordinary ledger entries that change balances. A movement and a funding mark may describe related real-world actions, but Iteration 1 does not link them and neither one creates, updates, or removes the other.

**Marking is a batch action.** Selecting several purchases and supplying one `funded_on` records that they became covered on the same date, whether that happened through a new transfer or money already being present. Per-purchase marking with a date entered each time would be tedious for exactly the case that motivated the feature (ten purchases covered together).

**Regular charges are not auto-marked.** Subscription charges are covered by the standing budget arrangement and so are genuinely funded the moment they post, which makes auto-marking tempting. It is rejected: a flag that sets itself carries no information and cannot catch the month the arrangement is forgotten, which is the discipline failure the feature exists to catch. Batch marking makes clearing a month's subscriptions a few seconds of work instead of a chore.

**Unmarking is an ordinary action.** The first use of this feature is backfilling history from memory and old bank statements, which will produce mistakes. Removing a mark is a plain delete with no confirmation modal. Changing a date is unmark then re-mark; there is no in-place date edit, because a mark with a corrected date is not meaningfully the same record.

### 1.2 Schema

```sql
-- V21__credit_card_funding.sql

-- Wallet kind. Every existing wallet is cash-like; the card wallet is set to CARD
-- by hand after this migration (see Deployment data).
alter table account
    add column kind text not null default 'CASH';

alter table account
    add constraint account_kind_valid
        check (kind in ('CASH', 'CARD'));

-- One funding mark per card purchase.
--
-- Keyed by expense_id rather than a surrogate id: it makes a repeated mark an insert
-- conflict resolved by the database instead of an application-level existence check,
-- and it keeps `expense` itself write-once. Same shape as sheet_week_link, which is
-- keyed by week_id for the same reason.
create table expense_funding (
    expense_id        uuid        primary key references expense(id) on delete restrict,
    funded_on         date        not null,   -- when the purchase became covered
    marked_at         timestamptz not null default now(),
    marked_by_user_id text        not null,
    constraint expense_funding_marker_not_blank
        check (btrim(marked_by_user_id) <> '')
);
```

The expense foreign key is `restrict` because `expense` has no delete path, so a cascade would only obscure a bug.

No new index. The unfunded query is `expense left join expense_funding` filtered by `account_id`, which the existing `expense_account_spent_at_idx` and this table's primary key already cover. An index on `funded_on` would only serve a "everything funded on date X" query that nothing asks for.

Add `addTable("public", "expense_funding")` to the pgen `tableFilter` allowlist in [`build.gradle.kts`](../ktor/build.gradle.kts) and regenerate before writing repository code. `account` is already allowlisted, but the new column still requires regeneration to appear on the generated table object.

[`WalletFixtures.kt`](../ktor/src/test/kotlin/me/gpipi/support/WalletFixtures.kt) needs `insertTestAccount` to accept the new kind — as `kind: String = "CASH"`, so the existing call sites in `AccountServiceTest` and `AccountRoutesTest` keep compiling and only card-specific tests pass `"CARD"`.

### 1.3 Deriving the unfunded summary and per-purchase state

The summary and per-purchase state come out of the two hand-written SQL strings in [`AccountRepository`](../ktor/src/main/kotlin/me/gpipi/account/AccountRepository.kt), not the Exposed DSL. This is the fiddliest work in the iteration and the only part where a mistake compiles cleanly and returns wrong data.

**Wallet totals — `queryAccounts`.** Add `a.kind` to the projection and one more `left join` alongside the existing `budget_counts` / `incoming` / `outgoing` / `spending` subqueries, using conditional aggregation so one pass yields the unfunded amount and count:

```sql
left join (
    select e.account_id,
           coalesce(sum(e.amount) filter (where f.expense_id is null), 0)     as unfunded_amount,
           count(*)               filter (where f.expense_id is null)         as unfunded_count
    from expense e
    left join expense_funding f on f.expense_id = e.id
    group by e.account_id
) funding on funding.account_id = a.id
```

`AccountRecord` gains `kind`, `unfundedAmount`, and `unfundedCount`, which means four coordinated edits: the `select` list, the `rs.get*` block at the bottom of `queryAccounts`, the data class, and `AccountRecord.toResponse()` in [`AccountRoutes`](../ktor/src/main/kotlin/me/gpipi/account/AccountRoutes.kt).

> The SQL coalesces to `0`, but the **`null` for cash wallets is applied in Kotlin**, not SQL — set both funding fields to `null` whenever `kind != "CARD"`. Doing it in SQL cannot distinguish "not a card wallet" from "a card wallet with nothing outstanding", and those must render differently.

**Per-transaction state — `listTransactions`.** The expense arm gains `left join expense_funding f on f.expense_id = e.id` plus `f.funded_on`.

> `listTransactions` is a `union all` of two arms, and **`union all` matches columns by position, not by name.** The money-movement arm must therefore append `null::date as funded_on` in the same position, or Postgres rejects the statement. Both arms already follow this convention for `merchant`, `source_text`, `category_name`, `direction`, and the counterparty columns — extend it, do not deviate from it.
>
> The seven positional `?` account-id arguments are order-dependent and are built in `args` further down the same function. The new join introduces no parameter, so that list is unchanged — but any reordering of the arms silently mismatches the arguments while still compiling.

`AccountTransactionRecord.Expense` gains `fundedOn: LocalDate?`, read with `rs.getObject("funded_on", LocalDate::class.java)`. `AccountTransactionRecord.Movement` does not — money movements are never markable.

Cursor paging is untouched. Funding is not part of the `(occurred_at, kind_rank, id)` ordering, so `encodeCursor`, `decodeCursor`, and the cursor predicate all stay exactly as they are.

### 1.4 API

Funding lives in the `account/` package. The read is a projection already assembled by `AccountRepository.listTransactions`, and the write is scoped to a wallet, so a new package for one table would fragment the feature rather than clarify it.

**Put the funding queries on `AccountRepository` itself, not a new repository class.** Both queries being changed — `queryAccounts` and `listTransactions` — already live there, so a separate `FundingRepository` would either duplicate them or need its own read access to `account` and `expense` for no benefit. `AccountService` already holds a `repository` reference; nothing new is threaded through.

| Route | Body | Purpose |
|---|---|---|
| `POST /api/accounts/{id}/funding` | `{ expenseIds: [...], fundedOn }` | Mark one or more purchases funded |
| `DELETE /api/accounts/{id}/funding/{expenseId}` | — | Remove a mark |

Both are wallet-scoped so the guards fall out of the path rather than needing to be remembered:

- the wallet exists, else `404`; its `kind` is `CARD`, else `400` — funding a cash wallet is meaningless, not merely unsupported;
- `expenseIds` is non-empty and holds at most 100 ids, matching the existing page-size ceiling on `/transactions`;
- every `expenseId` parses as a UUID, exists, and has `account_id` equal to the path wallet, else `400`;
- `fundedOn` parses as an ISO date and is not in the future, reusing the existing `Asia/Tokyo` date rule while naming the field correctly in its error text;

`DELETE` applies the same wallet guards, so removing a mark on a cash wallet is also a `400`.

**Follow the existing result-type idiom rather than throwing.** Every mutation in this package returns a sealed result that a private extension maps to HTTP, exactly as `AccountMutationResult`/`respondAccountMutation` and `MovementResult`/`respondMovementResult` already do:

```kotlin
sealed interface FundingResult {
    data class Marked(
        val marked: List<UUID>,
        val alreadyMarked: List<ExistingFundingRecord>,
    ) : FundingResult
    data object Removed : FundingResult          // → 204, including the no-op case
    data object NotFound : FundingResult         // → 404, wallet only
    data class Invalid(val message: String) : FundingResult   // → 400
}
```

Add `respondFundingResult` beside the two existing mappers in `AccountRoutes`, and `@Serializable` request/response types in the same file following its naming: `MarkFundingRequest`, `FundingResponse`, `ExistingFundingResponse`.

The response reports outcomes per expense rather than a bare success, following the changed/skipped shape `ShoppingService` already uses:

```json
{ "marked": ["<expense_uuid>"], "alreadyMarked": [{ "expenseId": "…", "fundedOn": "2026-06-14" }] }
```

`alreadyMarked` carries the existing date so a member who re-marks with a different date sees which one won instead of silently losing their input.

`marked_by_user_id` comes from `call.principal<UserSession>()?.userId`, responding `401` when absent — the same two lines that open the `POST /api/money-movements` handler.

Both routes sit inside the existing `/api` composition, so the signed session cookie and exact-`Origin` protection on unsafe methods already apply. **Add no route-level auth of your own**; doing so would diverge from every other finance route.

`AccountTransactionResponse` gains nullable `fundedOn`, populated only for `EXPENSE` rows. `AccountResponse` gains `kind`, plus `unfundedAmount` and `unfundedCount`. Both funding fields are null for `CASH` wallets rather than zero — zero would claim a card wallet with nothing outstanding.

`UpsertAccountRequest` gains `kind`. It is freely editable in either direction after creation, since it drives presentation and gating rather than any historical value. Changing a wallet to `CASH` hides its funding presentation but does not delete existing marks; changing it back to `CARD` reveals them again.

### 1.5 Web app

**Selection state lives in [`WalletDetailPage`](../web-app/src/wallets/WalletDetailPage.jsx), not in `WalletTransactions`.** `WalletTransactions({ query })` is currently a pure renderer over the query prop, and its `TransactionCard` is a non-interactive leaf. It gains `walletKind`, `selectedIds`, and `onToggleSelect`, and renders a checkbox only when `walletKind === 'CARD'`, `item.kind === 'EXPENSE'`, and `item.fundedOn` is null. An already-funded expense shows a `Chip` reading `Set aside on 14 Jun 2026`, reusing the existing `dateFormatter` in that file rather than adding a second date format.

Hold selection as a `Set` of expense ids. It survives `fetchNextPage` naturally because `useInfiniteQuery` accumulates pages, so selecting across several pages needs no extra work. Cap the set at 100 ids to match the API: once full, keep selected checkboxes enabled for deselection and disable the remaining unchecked boxes with an accessible limit message.

After a successful request, clear every resolved id — both `marked` and `alreadyMarked` — before invalidating the queries. Also remove any selected id that stops being an unfunded expense after refreshed data arrives, including when the wallet is edited from `CARD` to `CASH`. This prevents a hidden selection from keeping the contextual bar alive.

On mobile, a non-empty selection opens a sticky contextual bar above the navigation dock showing the selected count, selected amount, and **Set aside** action. This keeps the batch action within one-handed reach after loading and selecting older purchases. Checkboxes mean current selection only; after a successful mark, the checkboxes disappear and the dated chips carry the funding state.

The marking form uses the shared `AnimatedBottomSheet` on phones and a bounded dialog from medium widths upward. It names the selected count and amount, opens with an empty `Date money was set aside` field, immediately shows its required helper, and keeps `Mark as set aside` unavailable until the date is valid. It submits directly without a separate review step because unmarking is immediate and non-destructive. Do not add explanatory panels to this surface.

**The date field uses the shared `AdaptiveDateField` holding an ISO string.** It needs no date-library dependency: desktop retains the native `TextField type="date"`, while mobile uses the existing calendar drawer. Copy the `occurredOn` validation structure in [`MoneyMovementEditor`](../web-app/src/wallets/MoneyMovementEditor.jsx), including its string comparison against `today`, but use funding-specific messages: `Choose the date these purchases became covered.` and `Future set-aside dates are not allowed.`

> One deliberate divergence from that pattern: `MoneyMovementEditor` initialises `occurredOn: today`. The funding date field must initialise **empty** and treat empty as a validation error, because a today-default would silently falsify the backfill this feature exists for. See *Two Dates, Not One*.

`queries.js` gains `useMarkFunding` and `useUnmarkFunding`. Both invalidate `walletKeys.all`, `walletKeys.detail(id)`, and `walletKeys.transactions(id)` — the same three keys `invalidateMovementQueries` already invalidates, and for the same reason: the wallet card total, the detail summary, and the transaction rows all change together.

On an ordinary successful mark, close the form and announce the mockup's two-part status: `<count> purchases marked set aside` and the formatted funding date. A partial concurrent result must instead say how many were newly marked and how many were already set aside; never claim that every selected row was newly changed.

Format `fundedOn` as a date-only value in `Asia/Tokyo`; do not pass the bare ISO date through browser-local timezone conversion, which can render the previous day outside Japan.

`WalletEditor` gains the kind field through the shared `AdaptiveSelect`, with options labelled **Cash** and **Credit card** mapping to `CASH` and `CARD`. Include the type in the review stage as well as the form.

### 1.6 Concurrency

Marking is naturally idempotent and needs no expected-version token.

- The batch runs in one flat `dbQuery` block.
- Each mark is an `insertIgnore` against the primary key. Zero inserted rows means already marked, which becomes an `alreadyMarked` entry rather than an error — the same "inserted count is the signal" pattern used for `inbound_message.event_id`.
- Unmarking a row that is not there is a no-op, not a `404`.

Unlike a shopping-item edit, there is no lost-update risk to guard: nothing is being overwritten. Two members marking the same purchase concurrently produce one row, and the one whose `funded_on` lost is told so in the response.

### Definition of Done

- [ ] `V21` migration applied; `expense_funding` registered in the pgen allowlist and both tables regenerated
- [ ] `account.kind` defaults every existing wallet to `CASH`; the check constraint rejects any other value
- [ ] Wallet create and update accept and persist `kind`; kind is editable after creation
- [ ] A purchase in a `CARD` wallet can be marked funded with a backdated `funded_on`
- [ ] `funded_on` has no today-default anywhere in the API or the UI
- [ ] A future `funded_on` is rejected, consistent with money movements
- [ ] Several purchases are markable in one action against a single `funded_on`
- [ ] Re-marking an already-marked purchase reports it as already marked, with the date that won, and changes nothing
- [ ] Unmarking removes the row; unmarking an unmarked purchase is a no-op rather than an error
- [ ] Marking a purchase in a `CASH` wallet is rejected
- [ ] Marking a purchase that belongs to a different wallet than the path wallet is rejected
- [ ] An empty `expenseIds` array and a batch of more than 100 are both rejected
- [ ] Removing a mark on a `CASH` wallet is rejected
- [ ] Money movements are never markable through the API or the UI
- [ ] A funding mark writes no money movement and changes no wallet balance
- [ ] The unfunded total and count are derived from missing `expense_funding` rows, not from any balance projection
- [ ] The unfunded figures are `null` for a `CASH` wallet and `0` for a `CARD` wallet with nothing outstanding
- [ ] Money-movement rows carry no `fundedOn`, and transaction cursor paging behaves exactly as before
- [ ] `CARD` wallets lead with the unfunded total and count; `CASH` wallets render unchanged
- [ ] A funded purchase shows its `funded_on` in the wallet transaction list
- [ ] The wallet detail summary shows the unfunded total and count; no lifetime funded total is shown
- [ ] Selection survives loading older transactions, and successfully marked rows leave the selection
- [ ] Selection never exceeds 100 purchases; concurrent `alreadyMarked` rows and rows made ineligible by a kind change also leave the selection
- [ ] No date-picker or date-formatting dependency was added to `web-app`
- [ ] Card wallet detail and the marking flow work on mobile with one-handed reach and no horizontal scroll
- [ ] The mixed, selected, empty-date, success, all-covered, and immediate-unmark states match the product copy and behavior shown in the Iteration 1 mockup
- [ ] PostgreSQL-backed tests extending `PersistenceTest` and reusing the `insertTestAccount`/`insertTestCategory` fixtures cover the primary-key conflict, the expense foreign-key restriction, and the check constraint
- [ ] A persistence test asserts the two derived figures against a wallet holding a mix of funded and unfunded purchases, so the `filter (where …)` aggregation is proven rather than assumed
- [ ] Route tests in `AccountRoutesTest` cover the wallet-kind guard, the cross-wallet guard, the future-date guard, and the batch partial-outcome response
- [ ] A Playwright flow marks several purchases with a backdated date and asserts the summary and per-row dates

### Deployment data

Not repository-verifiable; these are one-time operator actions against the live database.

- [ ] The existing card wallet's `kind` is set to `CARD`
- [ ] Historical card purchases already funded are marked with the real dates they became covered, using transfer dates from bank statements where a transfer was involved

---

# Iteration 2 — Statements and Reconciliation

Record a published statement, link the purchases it bills, and see what it debits and when. Entered by hand: no upload, no parsing, no model.

### 2.1 The surfaces

**Card wallet detail** gains a statements list and one derived line answering the question iteration 1 could not:

```
Debits 27 Aug 2026        ¥42,300
```

**Statement detail** is the reconciliation screen.

```
JCB · Statement 20 Aug 2026

Debits 27 Aug 2026                     Total   ¥42,300
                                     Matched   ¥38,100
                                 Unaccounted    ¥4,200

⚠ ¥4,200 of this statement is not matched to a recorded purchase.

BILLED BY THIS STATEMENT
  Supabase         ¥3,600   12 Jun    Set aside on 14 Jun   ✕
  OpenRouter       ¥4,200   12 Jun    Not set aside         ✕

UNBILLED PURCHASES ON THIS CARD              [ Add 2 selected ]
  ☑ Supabase       ¥3,600   12 Jul
  ☑ Supabase       ¥3,600   12 Aug
  ☐ Anthropic      ¥8,900   09 Aug
```

The two identical Supabase rows are the case from *Equal Candidates Bind Oldest First*: same merchant, same amount, distinguishable only by date. **Candidates are ordered oldest first**, so the obvious selection is the correct one. That ordering is the whole mechanism in this iteration — there is no matcher to tie-break yet.

Funding state from iteration 1 renders beside each billed purchase, because "this statement debits in six days and two of its charges were never funded" is the sentence the two iterations exist to produce together.

**Unaccounted is the headline number, and it detects unrecorded charges without reading the PDF.** `total_amount − sum(linked amounts)` is arithmetic over data already present. It cannot say *what* the ¥4,200 was, but it proves something is missing and gives an amount to search the bill for. That is most of iteration 3's value at none of its cost, and it should be weighed before committing to extraction.

Statements are **editable and deletable**. A hand-entered total will be fumbled, and a statement entered against the wrong card has to go. Deleting one removes its links and returns its purchases to unbilled; it never touches funding marks or expenses.

### 2.2 Schema

```sql
-- V22__card_statements.sql

create table card_statement (
    id                 uuid        primary key default gen_random_uuid(),
    account_id         uuid        not null references account(id) on delete restrict,
    issued_on          date        not null,   -- printed issue date; the 20th for this card
    debited_on         date        not null,   -- printed debit date; entered, never derived
    total_amount       bigint      not null,
    movement_id        uuid        references money_movement(id) on delete restrict,
    note               text,
    created_by_user_id text        not null,
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now(),
    unique (account_id, issued_on),
    constraint card_statement_total_not_negative
        check (total_amount >= 0),
    constraint card_statement_debit_not_before_issue
        check (debited_on >= issued_on),
    constraint card_statement_creator_not_blank
        check (btrim(created_by_user_id) <> '')
);

create index card_statement_account_issued_idx
    on card_statement (account_id, issued_on desc);

-- Which purchases a statement bills, and for how much.
--
-- amount exists from the first migration rather than being added later, because an
-- installment purchase (分割払い) is one expense billed across several statements. A
-- foreign key on `expense` could not express that, and retrofitting it after months
-- of reconciliation would mean a migration plus a backfill.
create table card_statement_expense (
    statement_id      uuid        not null references card_statement(id) on delete cascade,
    expense_id        uuid        not null references expense(id) on delete restrict,
    amount            bigint      not null,
    linked_at         timestamptz not null default now(),
    linked_by_user_id text        not null,
    primary key (statement_id, expense_id),
    constraint card_statement_expense_amount_positive
        check (amount > 0),
    constraint card_statement_expense_linker_not_blank
        check (btrim(linked_by_user_id) <> '')
);

create index card_statement_expense_expense_idx
    on card_statement_expense (expense_id);
```

The composite primary key makes a repeated link an insert conflict rather than a duplicate row, exactly as `expense_funding`'s single-column key does in iteration 1.

**This index is required, unlike iteration 1's.** The busiest read is from the expense side — *is this purchase billed, and when does it debit* — and the primary key's leading column is `statement_id`, so it cannot serve that direction.

`on delete cascade` from the statement is deliberate: deleting a mis-entered statement should drop its links. The expense side is `restrict`, since expenses are never deleted.

`total_amount >= 0` permits a zero-usage statement. A **net-refund statement is out of scope**, consistent with iteration 1 not modelling refunds; the manual `money_movement` adjustment path remains the answer for a credit.

Both tables go in the pgen `tableFilter` allowlist before regenerating.

### 2.3 Invariants

Three rules hold on every link write. Only the first can be a database constraint, so the other two are enforced in the service, inside the transaction.

| Invariant | Why | Enforced by |
|---|---|---|
| A link's amount is positive | A zero or negative billing line is a data error | Check constraint |
| Per expense, `sum(link.amount) <= expense.amount` | A purchase cannot be billed for more than it cost. Equal for a single charge, less for a partially billed installment | Service |
| Per statement, `sum(link.amount) <= total_amount` | You cannot link more than the statement bills | Service |

A linked expense must also belong to the statement's `account_id`. This is checked in the service rather than by a composite foreign key, because `expense` has no unique key on `(id, account_id)` to reference and adding one for this alone is not worth the index.

`unaccounted` is `total_amount − sum(link.amount)`, and follows from the third invariant being an inequality rather than an equality.

### 2.4 API

Lives in `account/statements/`, mirroring how phase 5 sub-packages `training/imports/`. Statements are a card-wallet concern and reuse the wallet and expense projections already in `AccountRepository`, so a top-level package would separate them from the reads they depend on.

| Route | Purpose |
|---|---|
| `POST /api/accounts/{id}/statements` | Record a published statement |
| `GET /api/accounts/{id}/statements` | List a card's statements, newest first |
| `GET /api/card-statements/{sid}` | Detail, billed purchases, and unbilled candidates |
| `PUT /api/card-statements/{sid}` | Correct a mis-entered statement |
| `DELETE /api/card-statements/{sid}` | Remove a statement and its links |
| `POST /api/card-statements/{sid}/expenses` | Link purchases |
| `DELETE /api/card-statements/{sid}/expenses/{expenseId}` | Unlink one purchase |

Creation is wallet-scoped so the `kind == "CARD"` guard falls out of the path, as in iteration 1. The rest key off the globally unique statement id — the same mix of nested and top-level routing the package already uses for `/api/accounts/{id}/transactions` versus `/api/money-movements`.

Validation, beyond what the constraints cover:

- `issued_on` is not in the future — a statement cannot be recorded before it is published;
- **`debited_on` may be in the future**, and normally is. This card issues on the 20th and debits on the 27th, so the whole point is recording a statement during the week before it settles. Do not copy iteration 1's future-date rejection onto this field;
- a duplicate `(account_id, issued_on)` is a `409`, following the `DuplicateName` precedent rather than a `400`;
- link bodies carry `expenses: [{ expenseId, amount? }]`, with `amount` defaulting to the expense's full amount. The optional field is what makes an installment expressible without a second endpoint shape;
- non-empty, at most 100 entries per batch, matching iteration 1.

Sealed result types and `respond*` mappers follow §1.4 exactly. `created_by_user_id` and `linked_by_user_id` come from `call.principal<UserSession>()?.userId`.

**Neither date is configured, and only one is defaulted.** The two have opposite reliability, so they are treated differently:

- `issued_on` defaults to the previous statement's `issued_on` plus one month. An issue date is a fixed calendar day, so this is right every time. The first statement on a card has no prior and is typed.
- `debited_on` has **no default at all** and is always typed from the bill.

A generated debit default would have to guess the weekend and 祝日 rollback, and would then propagate its own error: roll forward from a month where the 27th was adjusted to the 25th and the following month defaults to a wrong 25th. Since the date is printed on the bill being read anyway, a default here buys a few seconds and risks recording a debit date that never happens.

This is also why the card's closing and payment days are **not** stored as configuration on `account`. See *Deferred* for the one thing that would change that.

### 2.5 Web app

A `statements/` directory beside `wallets/`, reusing three patterns rather than inventing any:

- **batch selection** — the `Set` of ids held by the parent page, with `WalletTransactions`' prop shape from §1.5;
- **date entry** — plain `TextField type="date"` per §1.5, for both date fields. `issued_on` prefills from the previous statement; `debited_on` starts empty and, like iteration 1's funding date, treats empty as a validation error rather than defaulting;
- **invalidation** — after any statement or link write, invalidate `walletKeys.all`, `walletKeys.detail(id)`, `walletKeys.transactions(id)`, and the new statement keys. Wallet totals, the transaction rows, and the statement all move together.

Deleting a statement needs a confirmation step, unlike unmarking funding: it removes several links at once and is not a single-field correction.

### 2.6 Concurrency

- Statement creation relies on `unique (account_id, issued_on)`, so entering the same statement twice is a conflict rather than a second row.
- Link batches run in one flat `dbQuery` block, each row an `insertIgnore` against the composite key.
- **The two sum invariants are read-then-write and therefore racy.** Two members linking to one statement concurrently could each pass the check and jointly exceed the total. Take `pg_advisory_xact_lock` on the statement id at the start of the transaction, matching the transaction-scoped advisory locks `shopping/` already uses to serialise competing operations on one identity.

### Definition of Done

- [ ] `V22` migration applied; both tables registered in the pgen allowlist and regenerated
- [ ] A statement records `issued_on`, `debited_on`, and `total_amount` against a `CARD` wallet
- [ ] Recording a statement against a `CASH` wallet is rejected
- [ ] A future `issued_on` is rejected; a future `debited_on` is accepted
- [ ] `issued_on` prefills from the previous statement on that card; the first statement prefills nothing
- [ ] `debited_on` has no generated default and rejects an empty value
- [ ] No closing-day or payment-day configuration exists on `account`
- [ ] No Japanese holiday calendar or holiday dependency was introduced
- [ ] A duplicate `(account_id, issued_on)` returns `409`
- [ ] Purchases are linkable in one batch, and a repeated link changes nothing
- [ ] Linking a purchase from a different wallet than the statement's is rejected
- [ ] Linking more than a statement's `total_amount` is rejected
- [ ] Linking more than an expense's own amount across all its statements is rejected
- [ ] A partial `amount` links an installment without a second endpoint shape
- [ ] `unaccounted` equals `total_amount` minus linked amounts, and is surfaced when non-zero
- [ ] Unbilled candidate purchases are ordered oldest first
- [ ] Two indistinguishable purchases differing only by date reconcile to the older one first
- [ ] Each billed purchase shows its iteration-1 funding state beside it
- [ ] The card wallet shows the amount and date of its next expected debit
- [ ] No billing status column exists; billed and debited are both derived
- [ ] Deleting a statement removes its links, returns its purchases to unbilled, and leaves funding marks and expenses untouched
- [ ] Deleting a statement is confirmed; unlinking a single purchase is not
- [ ] Concurrent link batches against one statement cannot jointly exceed its total
- [ ] PostgreSQL-backed tests extending `PersistenceTest` cover the composite-key conflict, the unique statement key, both foreign-key rules, and every check constraint
- [ ] Persistence tests prove both service-enforced sum invariants, including the concurrent case
- [ ] Route tests cover the kind guard, the cross-wallet guard, the two date rules, the duplicate conflict, and the batch partial-outcome response
- [ ] A Playwright flow records a statement, links purchases, and asserts unaccounted and the derived debit line

### Operational verification

Not provable from the repository. These are the reasons this iteration exists before iteration 3.

- [ ] **One full billing cycle reconciled end to end**, and the model held without a schema change
- [ ] Recorded whether any statement contained a charge that was never logged, and how often
- [ ] Recorded whether installments appeared at all, and whether the link amount was needed in practice
- [ ] Noted which reconciliation interactions were tedious enough to be worth automating in iteration 3

## Deferred

Each of these was considered and cut. The condition that would revive it is recorded, because the reasoning is what keeps it deferred.

**Iteration 3 — statement PDF import.** Upload the issued statement, extract its line items, match them to recorded purchases, and review before applying. This is the only way to learn *what* an unaccounted amount was rather than merely that it exists. Deferred until iteration 2 has run a full cycle, because the interactions worth automating are not yet known.

Five things are already settled about its design and should not be relitigated:

**The issuer offers PDF only**, so extraction needs a model plus server-side text extraction. No JVM PDF library is currently a dependency; Apache PDFBox is the natural addition since it yields text with positions rather than a flattened string.

**The training import's safety property does not port.** Phase 5's validation rests on the Sheets API returning cell addresses beside formatted display values, so the server can assert that every returned string exactly equals the value at its cited address. A PDF has no addresses. The most that can be recovered is asserting each returned string appears verbatim in server-extracted text — which catches fabrication but not misattribution, such as a right amount paired with the wrong merchant.

**The statement total is the replacement gate, and it is stronger.** Extracted lines must sum to the printed `total_amount`, and an import that fails that check is refused outright. This is arithmetic rather than string comparison, and it catches dropped lines, duplicated lines, and digit errors in one assertion — an invariant the training import never had available.

**Extraction and matching are separate jobs with different tools.** Extraction is the model's work. Matching is mostly not: amount plus approximate date resolves most lines uniquely at household volume, so follow the pattern the Sheet write-back already uses — *match deterministically where possible, use the model only as a fallback*. That confines the model to genuine ambiguity and to merchant strings the statement mangles into half-width katakana or truncated romanisation.

**Ambiguous amounts break ties oldest-first**, per *Equal Candidates Bind Oldest First*. Iteration 2 guarantees this only as a list ordering; iteration 3 must implement it as a deterministic matcher rule rather than relying on whichever row the query returned.

One new ingress class also needs pricing in: this would be the first browser file upload in the system, requiring multipart handling, size and content-type limits, and a decision about whether the PDF is **retained**. A card statement is the most sensitive document this application would ever hold, so retaining it means updating the security section of [architecture.md](architecture.md) rather than quietly storing a blob.

**Revive when** iteration 2's operational verification shows transcription is the bottleneck — specifically, when unaccounted amounts appear often enough that hunting them on the PDF by hand becomes the routine cost.

**Closing-day and payment-day configuration on `account`.** Storing each card's statement day and debit day, so the dates could be generated rather than typed. Cut because the generated value would be unreliable for the one date that matters — see §2.4 — and because a form default that saves four digits does not justify per-card date rules, a month-offset semantics decision, and end-of-month clamping. **Revive when** a forecast is wanted *before* a statement is published, such as showing an expected debit amount and date during the cycle. At that point the days stop being a form default and become real per-card data, which is exactly when they earn their columns.

**Installment scheduling.** Splitting a large purchase into monthly charges (分割払い) is existing household practice. Iteration 2 makes an installment *recordable* — `card_statement_expense.amount` lets one purchase be billed partially across several statements — but nothing generates or projects the remaining schedule. **Revive when** iteration 2's verification confirms installments actually occur and the remaining balance is worth showing.

**Suggested transfer matching.** Movements into the card wallet are already recorded with dates and amounts, so the app could propose *"a ¥30,000 transfer arrived on 14 Jun — does it cover these four?"*, automating the amount-matching being done by eye today. Cut from Iteration 1 because manual marking has to exist and be trusted first. A later iteration can add a movement association if its matching workflow needs one. **Revive when** manual marking is in routine use and the batch sizes make suggestion worth the ambiguity.

**Free-money projection on the bank wallet.** Showing the designated bank account's balance net of what is committed to cards. Iteration 2 supplies the missing half — an upcoming debit now has a known amount and date — so the remaining obstacle is a wiring question, not a modelling one: whether funding movements into the card wallet originate from a tracked bank wallet or from outside the tracked set. That determines whether the bank wallet's recorded balance is already net of committed money or not, and answering it wrongly double-counts. **Revive when** iteration 2's first reconciled cycle makes the actual movement wiring observable.

**Payment method independent of category.** See *Why Payment-Method Routing Is Not Part of This* for the full reasoning and its specific revival condition.
