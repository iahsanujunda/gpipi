# Household Assistant Design System

Status: working baseline for the Phase 2 frontend.

This document is the canonical design direction for the React application. It records the decisions already made for the mobile experience and separates them from details that still need design work. The current React scaffold does not yet implement every rule below.

Related references:

- [Phase 2 product and API plan](phase2.md)
- [Budget page, default state](mockups/budget-mobile-default.svg)
- [Budget utilization states](mockups/budget-spend-vs-cap-views.svg)
- [Manual budget carry-forward flow](mockups/budget-carry-forward-views.svg)
- [Wallets and money movement flow](mockups/payday-funding-views.svg)
- [Credit card funding marks flow](mockups/credit-card-funding-views.svg)
- [Activity page, default state](mockups/activity-mobile-default.svg)
- [Activity mobile drawer states](mockups/activity-mobile-drawer-states.svg)
- [Navigation launcher, resting and expanded states](mockups/budget-mobile-navigation-states.svg)
- [Training complete manual flow](mockups/training-manual-flow.svg)
- [Training complete Google Sheet import flow](mockups/training-import-flow.svg)
- [Source color palette](https://coolors.co/palette/3fc1c0-20bac5-00b2ca-04a6c2-0899ba-0f80aa-16679a-1a5b92-1c558e-1d4e89)

## Product principles

### Mobile is the primary environment

The app is most often used on a phone immediately after a household transaction. Every core task must therefore work comfortably with one hand, without horizontal scrolling, and without requiring a desktop-sized table.

Desktop layouts are enhancements of the mobile experience, not a separate product.

### Slack is the front door

Users normally reach the frontend from a magic link posted by the Slack bot. A valid browser session may be reloaded directly, but a fresh or expired session returns to Slack to obtain a new link.

Slack is an entry and re-authentication path, not persistent browser chrome. The authenticated app does not reserve a global Return to Slack control; expired sessions use the access-required flow to guide the member back to Slack.

### Put the current task first

Navigation stays visually quiet until requested. Pages should lead with the user's current information and action, use progressive disclosure for secondary options, and make important financial changes explicit before committing them.

### Preserve trust in financial data

- Format money consistently and align values so they are easy to compare.
- Never rely on color alone for state or validation.
- Confirm budget mutations before saving.
- Deactivate budget lines instead of deleting historical references.
- Treat wallet balances as projections of recorded movements and expenses; never imply bank synchronization.
- Permit negative wallet balances and explain them as valid recorded state, not an error.
- Keep loading, empty, error, saved, and unsaved states visible and unambiguous.

## Application shell

### No persistent top app bar

The authenticated application has **no global top header or app bar** on any viewport. This is a locked shell rule, not a Budgeting-specific optimization:

- Do not render `gpipi`, `Household Assistant`, a logo, or a global back button above every page.
- The fixed bottom navigation launcher is the persistent app identifier and primary navigation control.
- Each top-level route begins with its own single `h1` inside page content.
- A true drill-down view may render a contextual back control beside its local title, but that control belongs to the view and must not recreate branded global chrome.
- Dialogs and bottom drawers use their own local title and Back/Close action.
- New features must inherit this headerless shell. Do not introduce route-specific or desktop-only global headers.

Signing out remains a secondary action whose placement is feature-level work; it is never justification for restoring a persistent header.

### Page frame

- Use `min-height: 100dvh` so the shell follows the mobile browser viewport.
- Apply `env(safe-area-inset-top)` directly to the page frame now that no header owns the top safe area, and use `env(safe-area-inset-bottom)` for the navigation dock.
- Use a `16 px` horizontal gutter on phones and `24 px` from tablet widths upward.
- Reserve enough bottom padding that content is never hidden by the navigation launcher.
- Keep the content column readable on larger screens; the current maximum width is `1120 px`.

## Navigation launcher

The primary navigation is a bottom-centred branded launcher rather than a persistent tab bar. It behaves like a labelled speed dial and is housed in a **fixed bottom navigation dock**.

### Fixed bottom navigation dock

The dock is a full-width, fixed-position **content-occluding surface**. Its purpose is to prevent scrolling page content from appearing immediately to the left or right of the launcher.

- Fix the dock to the bottom of the viewport across its full width.
- Use the page background color so the dock reads as protected space rather than a separate toolbar.
- Set its height to `72 px` plus `env(safe-area-inset-bottom)`, slightly taller than the `56 px` launcher.
- Layer it above scrolling page content. While navigation is open, continue the same `color-scrim` overlay across the dock so it dims exactly like the page background; only the launcher remains visually above that dimming layer.
- Allow content to scroll behind the dock, where it is occluded, while reserving enough page-bottom padding for the final content to scroll fully clear of it.
- The dock remains the content-occluding surface; its temporary translucent overlay is the scrim continuation.

### Resting state

- Show one `56 × 56 px` circular brand button above the bottom safe area.
- The future household brand mark will replace the temporary icon.
- Give the control an accessible name such as `Open navigation`.
- Expose `aria-expanded="false"` and `aria-controls` for the menu it owns.

### Expanded state

- Dim the page with the navigation scrim.
- Change the launcher icon to an unambiguous close icon.
- Cross-fade and rotate the brand and close icons within the unchanged launcher circle over `280 ms`; do not replace the entire control.
- Stack the labelled navigation pills above the launcher.
- Introduce every action group with the same high-contrast section header: white uppercase text on `color-heading`, followed by a `color-brand-accent` rule. Do not place group labels directly on the scrim.
- Each pill is at least `48 px` high, with at least `8 px` between touch targets.
- Mark the active destination with a filled primary pill, white text, and `aria-current="page"`.
- Set `aria-expanded="true"` on the launcher.

Once Wallets ships, the order from top to bottom is:

1. Wallets
2. Budgets
3. Activity
4. Shopping list

Slack magic links may deep-link directly to any destination.

### Route-aware page actions

The launcher keeps one stable identity, while its expanded contents may include one or more actions contributed by the current page.

- On Wallets, show `Add wallet or account`; on Budgeting, show `Add budget line`. Do not show a page action on Activity or Shopping list.
- Render contextual actions as buttons and destinations as links.
- Label the action group `Page actions` outside its buttons, using the same section-header treatment as `Navigation`. An action button contains only its icon and action label.
- Stack multiple page actions in registration order with the same `220 px` pill width and `8 px` gap as navigation. Retain the accent border so action buttons remain distinguishable from destination links without relying on the group label alone.
- Keep the rare page action above the destinations, leaving frequent navigation closer to the thumb.
- Selecting an action closes the launcher before invoking that action. Add actions open their corresponding adaptive create dialog.
- Do not change the resting launcher icon or accessible name according to the page action.
- Populated Budgeting views do not repeat a persistent Add button in page content. The empty state is the deliberate exception and exposes `Add first budget line` directly.

### Interaction rules

- Open by tapping the launcher.
- Close by tapping the launcher, tapping the scrim, pressing `Escape`, or using browser Back while the menu is open.
- Return focus to the launcher when the menu closes without navigation.
- If the current page has unsaved edits, navigation must enter the unsaved-changes confirmation flow.
- Keep the pills in logical DOM and focus order; do not make visual animation order the keyboard order.

## Color system

### Brand ramp

The supplied palette is preserved as a design ramp. Semantic UI roles must use the tokens in the next section instead of selecting an arbitrary ramp value.

| Token | Value | Intended range |
|---|---:|---|
| `brand-100` | `#3FC1C0` | Light accent |
| `brand-200` | `#20BAC5` | Decorative accent |
| `brand-300` | `#00B2CA` | Decorative accent |
| `brand-400` | `#04A6C2` | Decorative accent |
| `brand-500` | `#0899BA` | Decorative accent |
| `brand-600` | `#0F80AA` | Focus and interactive outline |
| `brand-700` | `#16679A` | Primary interaction |
| `brand-800` | `#1A5B92` | Primary hover or pressed state |
| `brand-900` | `#1C558E` | Dark brand support |
| `brand-1000` | `#1D4E89` | Headings and app identity |

### Semantic tokens

| Token | Value | Use |
|---|---:|---|
| `color-primary` | `#16679A` | Primary buttons, active navigation, links where appropriate |
| `color-primary-pressed` | `#1A5B92` | Hover and pressed primary controls |
| `color-brand-accent` | `#3FC1C0` | Brand mark and non-text accents |
| `color-focus` | `#0F80AA` | Keyboard focus ring |
| `color-heading` | `#1D4E89` | App name, page and card headings, strong icons |
| `color-text` | `#17312E` | Body copy and form values |
| `color-text-secondary` | `#526966` | Supporting copy and metadata |
| `color-page` | `#F4FAFB` | App background |
| `color-surface` | `#FFFFFF` | Cards, menus, dialogs and fields |
| `color-border` | `#C9E2E5` | Dividers, card and field outlines |
| `color-highlight` | `#DFF4F4` | Chips and selected soft backgrounds |
| `color-scrim` | `rgba(29, 78, 137, 0.30)` | Navigation overlay |
| `color-danger` | `#B42318` | Destructive actions and destructive errors |
| `color-danger-soft` | `#FDECEC` | Over-cap and error-supporting backgrounds |

`color-page`, `color-border`, and `color-highlight` are supporting tints derived for the interface; they are not additional brand colors.

### Contrast rules

- White on `color-primary` has a contrast ratio of approximately `6.1:1` and is approved for normal text.
- White on `color-heading` has a contrast ratio of approximately `8.4:1` and is approved for normal text.
- White on `brand-600` is approximately `4.48:1`; do not use that pairing for small text.
- `brand-100` through `brand-500` are accents or backgrounds, not white-text button colors.
- Text, icons, focus indicators, and control boundaries must meet WCAG 2.2 AA contrast requirements in their final context.
- Raw hex values should live in the theme definition. Components consume semantic tokens.

## Typography

Use **Inter Variable** with system sans-serif fallbacks. Keep the hierarchy compact and avoid extremely large dashboard headings on phones.

| Role | Size / line height | Weight | Notes |
|---|---|---:|---|
| Page title | `30 px / 36 px` | 700 | One primary title per view |
| Card title | `18 px / 24 px` | 700 | Budget names and section cards |
| Body | `16 px / 24 px` | 400 | Default readable copy |
| Supporting | `14 px / 21 px` | 400 | Descriptions and metadata |
| Label | `12 px / 16 px` | 650 | Chips and compact labels |

Form controls use at least `16 px` input text to avoid automatic zoom on iOS. Use tabular numerals for money and other values that users compare vertically.

## Spacing and sizing

Use a `4 px` base unit. Preferred spacing tokens are `4`, `8`, `12`, `16`, `24`, `32`, and `48 px`.

- Minimum general touch target: `44 × 44 px`.
- Navigation pills and primary mobile actions: at least `48 px` high.
- Mobile page gutter: `16 px`.
- Card internal padding: `20–24 px`.
- Section gap: `24–32 px`.
- Form control gap: `12–16 px`.
- Keep at least `8 px` of separation between independent touch targets.

## Shape and elevation

- Cards and grouped surfaces: `12 px` radius.
- Compact icon buttons: `10 px` radius unless circular by function.
- Navigation items and chips: fully rounded pills.
- Brand launcher: circle.
- Prefer borders and surface contrast over decorative shadows.
- Launcher elevation: `0 5px 14px rgba(29, 78, 137, 0.22)`.
- Cards use no shadow by default.

## Component guidance

### Adaptive mobile overlays

Phone interactions use one bottom-drawer language for selection, dates, and future popup dialogs. This is the standard mobile presentation, not an Activity-specific treatment.

- Below the medium breakpoint, selector fields open an option drawer and date fields open a calendar drawer. At medium widths and above, keep the platform-appropriate inline select and date controls.
- Future popup dialogs must use the same bottom-drawer shell on phones. Their content and action layout may differ, but their position, dismissal, motion, safe-area handling, and focus behavior do not.
- Anchor the surface to the viewport bottom and round its top corners to `16 px`. Include a visible `36 × 4 px` drag handle.
- The drawer must never cover the complete viewport. Its global maximum height is `calc(100dvh - max(24px, env(safe-area-inset-top)))`; a feature may set a smaller cap. Option and date drawers use `80dvh`.
- Keep the revealed area behind the drawer visibly dimmed with `color-scrim`. Tapping that area dismisses the drawer and communicates that the underlying page still exists.
- Dismiss on backdrop tap, explicit close, `Escape`, downward swipe, or browser Back. A flow that temporarily disables dismissal must explain why.
- Use one scrolling content region inside the drawer, contain overscroll there, and pad the bottom by at least `max(16px, env(safe-area-inset-bottom))`.
- Restore focus to the field or control that opened the drawer after the exit animation completes.
- Option rows are at least `48 px` high, use `listbox`/`option` semantics, and expose selection independently of color. Calendar days are at least `44 × 44 px`, live inside a labelled grid, and expose the selected date with `aria-pressed`.

### Budget page heading

Use `Budgeting` as the sole page heading. Do not add a persistent subtitle below it; the budget cards provide the necessary context.

### Budget card

On phones, render each budget line as a card rather than a compressed table row. Its read state contains:

- Name as the card title.
- Description as supporting text.
- Associated wallet/account by name, with a wallet icon. Do not hide this association inside Edit.
- The line's exact active window as a compact chip, for example `WEEKLY · 20–26 JUL` or `MONTHLY · 24 JUL – 24 AUG`. Monthly windows run payday-to-payday: the 25th, or the preceding Friday when the 25th is on a weekend. `windowEndExclusive` is never displayed as included, so the visible final date is one day before it. A range crossing a month boundary names both endpoints with a spaced en dash, such as `29 JUN – 5 JUL`, and remains on one line in a selectively wider period control.
- `SLACK ON` or `PLANNING ONLY` as a second chip, independently of color.
- Spent and exact difference as the primary financial values. Say `¥3,000 left` or `¥2,000 over`; do not make users infer the difference from a bar.
- Cap and real utilization percentage as supporting values.
- A compact utilization bar when the cap is greater than zero.

The utilization bar is a supporting comparison signal. Clamp its visual fill at `100%`, while displaying and announcing the real percentage, such as `110%`. Pair over-cap red with the `OVER CAP` label, exact overage, and percentage. When the cap is zero, say `No cap set` and omit the bar; spend against an unset cap is not an over-cap error.

### Manual carry-forward

The current-period card may surface the immediately previous period's signed balance without applying it automatically. Treat carry-forward as a secondary option, never as a featured card within the budget card:

- Show one quiet, full-width outlined action below utilization: `Add ¥… from last week/payday period` or `Subtract ¥… from last week/payday period`.
- Do not add a pending badge, pending heading, tinted container, unused/overrun summary, or instructional copy around the action.
- Keep the control at least `44 px` high. Do not show it for historical periods, zero balances, or lines with no cap.

Selecting the action opens the shared adaptive confirmation surface. Keep confirmation terse but decision-complete: budget and target window, source window with source spend versus allowance, current allowance, signed amount from the previous period, resulting allowance, and Back plus signed Add/Subtract action. Do not add generic explanatory prose.

After success, remove the action. A single subdued line may identify the amount already included from the prior period; do not replace the action with a status card, `PENDING`/`APPLIED` badge, or full allowance-breakdown panel. Announce concise success feedback without moving focus unexpectedly.

Utilization uses the effective allowance after carry, while the base cap and signed carry remain separately visible. If a carried overrun makes the effective allowance zero or negative, omit the percentage bar and show an explicit starting-deficit treatment instead. On desktop, place carry status and its action in the existing Difference area or an adjacent carry column only when space permits; preserve a minimum `44 px` action height and avoid compressing the financial columns.

Fetch budget definitions and spend projections independently. While spend is loading, keep the name, description, period, Slack state, and Edit action usable and show a local skeleton in the financial area. If only spend fails, keep the same budget details available and show an inline `Spending unavailable` state with a safe Retry action. Join the resources by category ID, never by display name.

Show a compact outlined Edit icon button on each phone card. From medium widths upward, adapt the same rows to a table with Budget line, Wallet, Spent / cap, Difference, Slack, and Edit columns. Weekly and monthly sections retain their own window controls; do not combine them into one household utilization bar.

The create/edit flow is locked in:

- On phones, use the shared animated bottom drawer. From medium widths upward, use a bounded centered dialog.
- Create and edit use the same fields: name, description, required wallet/account, integer JPY cap, weekly/monthly period, and Slack logging.
- If only one wallet exists, it may be preselected, but the field remains visible and appears in review.
- Keep `active` implicit for creation. Deactivation is a separate destructive action; there is no delete.
- A valid form advances to a review surface before any request is sent. Creation reviews the complete record; editing reviews changed fields only.
- API validation, conflicts, and request errors stay inside the editor without clearing entered values.
- Closing a dirty editor shows `Discard changes?`; `Keep editing` restores the form, and `Discard changes` closes without writing.
- Deactivation has its own confirmation surface and explains that historical expenses remain.
- After a successful write, close the editor, refresh the budget query, announce concise feedback, and temporarily mark the affected row with an accent border.

Changing the wallet association changes where future expenses are recorded. The review surface names that consequence; it must not imply that historical transactions will move.

### Wallets and money movement

Use `Wallets` as the page heading. The primary view is the wallet/account list, not a payday plan or global ledger.

- Each cash-wallet card shows the wallet name, assigned-budget count, and current balance derived from recorded activity. Use tabular numerals and allow negative values without an error treatment. A credit-card wallet keeps the same shell but leads with its not-yet-set-aside amount and purchase count instead of balance.
- The whole card opens wallet detail. A trailing right chevron provides the directional cue; keep one explicit `Move money` button on each card for the repeated payday-allocation workflow.
- `Move money` has exactly the same ledger behavior for cash and credit-card wallets. It does not read or change funding marks, and the set-aside interaction never launches or pre-fills it.
- `Add wallet or account` lives in the route-aware launcher. Creation asks for name, optional description, and wallet kind, then includes all three in the review step before writing.
- Wallet detail places an outlined Edit action next to the title. It shows balance, assigned budgets, and a newest-first transaction list scoped to that wallet. Credit-card detail makes the unfunded amount and count primary while keeping recorded balance as secondary context.
- Wallet transaction cards reuse Activity's hierarchy: description/source and signed amount on the first row, budget or movement chip next, and date/note metadata last.
- There is no standalone ledger view. Users inspect transactions from the wallet whose balance they affected.

Credit-card funding uses a separate checklist interaction from money movement:

- Only unfunded expense rows expose checkboxes. Checkboxes mean current batch selection, never funded state; money-movement rows expose neither checkboxes nor funding controls.
- A funded expense shows a dated `Set aside on <date>` chip. Its adjacent `Remove mark` action is immediate and returns the expense to the selectable state without changing a balance.
- A non-empty selection raises a sticky contextual bar above the navigation dock with selected count, selected amount, and the `Set aside` action.
- Selection is capped at 100 expenses to match the API. At the cap, unchecked rows are disabled but selected rows remain available for deselection.
- The marking drawer starts with an empty required `AdaptiveDateField`, shows the required helper immediately, names the selected count and amount, and contains no explanatory panel or review step. Its primary action is `Mark as set aside`.
- A successful mark clears both newly marked and concurrently already-marked ids from selection before refreshing the wallet list, detail, and transaction queries. Any selection made ineligible by a wallet-kind edit is also cleared.
- When nothing is outstanding, use `All recorded purchases set aside · Nothing needs attention` rather than making `¥0 · 0 purchases` the primary message.

The `Move money` flow uses the shared adaptive drawer on phones and a bounded dialog from medium widths upward:

- From and To each allow either a tracked wallet or `External account`, but at least one side must be tracked.
- When opened from a wallet card, preselect `External account` as From and the card's wallet as To. This makes the common payday top-up immediately usable.
- Center a `44 × 44 px` icon-only Swap button between the vertically stacked selectors. Use the primary-action background with white up/down opposed arrows; no visible `Swap` text is needed. Its accessible name is `Swap From and To`; it exchanges the endpoints, preserves amount/date/note, keeps focus on the button, and announces the new direction. It is an action button, never an on/off switch.
- External → tracked is a top-up; tracked → external is a send; tracked → tracked is a reallocation.
- Require a positive integer JPY amount. The occurrence-date control uses `Asia/Tokyo`, permits today or a past date, and never offers a future date; backend validation remains authoritative. Allow a note for salary source, side gig, correction context, or other detail.
- Request balance preview from the backend after endpoints, amount, and occurrence date are valid. Show before → after for tracked wallets only: one line for external top-up/send and two lines for reallocation. Never show a balance for External account.
- Treat preview values as authoritative at their displayed calculation time, not as reserved funds. Use a stable skeleton while refreshing; preserve input and offer Retry on failure. Invalid movement input keeps Review unavailable, but a slow or failed preview request does not: Review shows that the balance preview is unavailable and explains that final balances will be checked when the movement is recorded.
- On confirmation, replace the preview with the backend's post-write balances and refresh affected wallet queries. Negative results remain allowed.
- Review the occurrence date, From, To, amount, note, and projected balances when available before recording.
- A tracked-to-tracked reallocation is presented and announced as one action, never as two independent operations.

### Activity page

Use `Activity` as the page heading with one short supporting sentence explaining that the ledger contains household expenses recorded through Slack.

- Keep filters together in one bordered surface above the results. Category and sort span the available phone width; the From and To date fields may share a row.
- On phones, Category and Sort use option drawers while From and To use calendar drawers. See the [verified mobile drawer states](mockups/activity-mobile-drawer-states.svg).
- Show the visible result count beside the filter heading when space permits and directly below it on narrow screens.
- On phones, show one expense per card: merchant and amount form the primary row, category is a compact chip, and date is supporting metadata.
- From medium widths upward, present the same information as an accessible four-column table ordered Date, Merchant, Category, Amount.
- Amounts are right-aligned, use tabular numerals, and remain visually prominent without overpowering the merchant.
- Filters and sorting are client-side for this initial read-only view. Date ranges are inclusive.
- Loading, request failure, no recorded activity, and no filter matches are distinct states. A filtered empty state offers a direct Clear filters action.

### Training

Use `Training` as the page heading. Keep the active program visible as a compact status chip, then make the authored week the primary overview dimension. Reuse Budgeting's previous/next period language, but label by authored `Week N` rather than calendar dates. The current week is the lowest authored week with any workout that is neither completed nor skipped; show every workout authored for that week as a status-bearing row or card.

- Group labels use uppercase supporting text and a short accent rule. Exercise cards keep the prescription immediately above execution so targets remain available without resembling entered values.
- New execution controls are always blank. Render existing sets followed by exactly one empty editor; logging it reveals the next editor without manufacturing persisted placeholders.
- Label the primary execution field from the confirmed prescription type: `REPS`, `REPS / SIDE`, or `SECONDS`. Load, RIR, and note are optional, and execution is not constrained to equal the prescription.
- Set numbers are stable identities. If an earlier set is removed, later sets retain their numbers and the editor makes the choice between repairing the missing slot and logging the next new slot explicit.
- Logging and edits commit immediately. `Finish workout` changes lifecycle state and may finish partial execution; editing a completed workout leaves it completed, while `Resume workout` explicitly reopens it.
- Historical workout detail renders every prescription from the session snapshot. A movement with no logged sets is labelled `Prescribed · not logged`; never omit it or imply it was performed.
- Set deletion is a recoverable soft-delete and does not require a confirmation dialog. Logging the deleted slot restores it. This is the deliberate training exception to the general confirmation guidance for destructive actions.
- Week management uses the shared adaptive drawer. Skip and restore are explicit reversible actions, and logging against a skipped week restores it automatically.
- Historical and future authored weeks remain browseable. Highlight a non-current selection and offer `Current · Week N` as a one-tap return; keep the selected week in the route so Back from workout detail returns to the same overview.
- Mobile controls retain the standard `44 px` minimum touch target and remain clear of the fixed launcher dock. Do not introduce horizontal scrolling for set inputs.
- Desktop authoring exposes the active program and workouts alongside the current week. `Add workout` branches to manual authoring or Google Sheet import and never requests an expected program week count.
- Authoring supports ordered groups and prescriptions with their explicit execution types. Historical structure is archived/deactivated rather than hard-deleted when execution exists.

See the [complete manual flow](mockups/training-manual-flow.svg) for program creation, add-workout authoring, the default execution hierarchy, current and past weeks, gap repair, completed history, week lifecycle, and input types.

### Buttons

- Use one clear primary action per local task area.
- Primary: `color-primary` background with white text.
- Secondary: white surface, `color-primary` text, and a visible border.
- Destructive actions require explicit wording and confirmation; do not style ordinary cancel actions as destructive.
- Disabled controls must remain legible and must not be the only explanation for why an action is unavailable.

### Forms and validation

- Labels remain visible; placeholders are examples, not labels.
- Put validation messages beside the relevant field and explain how to recover.
- Preserve entered values after validation or network errors.
- Use the correct mobile keyboard: numeric input for JPY amounts and appropriate input modes elsewhere.
- Budget edits require a review or confirmation step before the mutation is committed.

### Status and feedback

- Show a skeleton when loading is likely to be perceptible rather than flashing a spinner immediately.
- Empty states explain what is missing and, when possible, provide the next action.
- Errors appear near the failed content with a retry action when retrying is safe.
- Success messages are concise and announced through an appropriate live region.
- Never show an optimistic success state for a financial mutation that the server has rejected.

## Motion

Motion should explain spatial change, not decorate routine actions.

### Navigation motion

- Open over approximately `320 ms` using `transform`, `opacity`, a subtle scale, and `cubic-bezier(0.2, 0.75, 0.2, 1)` so motion remains visible through the middle of the transition.
- Reveal items from bottom to top with an approximately `45 ms` stagger.
- Close in reverse over approximately `220 ms`.
- Animate only compositor-friendly properties such as `transform` and `opacity`.
- Under `prefers-reduced-motion: reduce`, use an opacity-only transition or update immediately.

### Bottom-drawer motion

- Enter from below the viewport over `520 ms` with `cubic-bezier(0.2, 0.75, 0.2, 1)` so meaningful travel remains visible through the middle of the transition.
- Exit toward the bottom over `320 ms` with `cubic-bezier(0.4, 0, 1, 1)`.
- Keep the drawer mounted until its exit movement completes so closing reads as a spatial transition rather than disappearing.
- Animate `transform`; do not animate layout height or the page behind the drawer.
- Under `prefers-reduced-motion: reduce`, use a `0 ms` transition and update immediately.

### Tactile control motion

- Buttons, icon buttons, list actions, and toggle buttons compress to `98%` scale and move down `1 px` while pressed.
- Reach the pressed state over `90 ms`, then settle back over `160 ms` with `cubic-bezier(0.2, 0.75, 0.2, 1)`.
- Apply this behavior to explicit action components rather than the raw button primitive so switches and checkbox internals do not shift.
- Under `prefers-reduced-motion: reduce`, remove the transform, transition, and ripple animation.

Other interface transitions should generally stay between `150–300 ms` and should not block input.

## Responsive behavior

- Start with the phone layout as the base CSS.
- Use a single-column budget-card list on narrow screens.
- Increase gutters and available card width progressively rather than changing interaction patterns at arbitrary device labels.
- Switch layouts only when content no longer fits comfortably; component-level container queries are preferred for reusable sections.
- Do not introduce horizontal scrolling for core forms or financial summaries.
- The permanent navigation treatment for wide desktop screens is still open; until it is designed, keep the same launcher behavior functional at all widths.

## Accessibility baseline

Every frontend contribution must meet these minimums:

- Semantic landmarks and heading order describe the page without visual position.
- All actions are usable by keyboard and have a visible focus indicator.
- Icon-only buttons have specific accessible names.
- The expanded launcher exposes its state and current destination to assistive technology.
- Focus is not trapped behind the navigation scrim.
- Touch targets and spacing meet the sizing rules above.
- Status, error, selection, and progress never rely on color alone.
- Text can enlarge without clipping, overlap, or horizontal scrolling.
- Motion respects the user's reduced-motion preference.
- Safe-area insets keep controls clear of mobile system UI.
- Drawers expose dialog semantics, keep focus out of the dimmed page, and return focus to their trigger after closing.

## Implementation boundary

The React app uses Material UI, so these tokens should become semantic theme values and component variants rather than scattered CSS literals. The app shell, navigation launcher, multi-action page-action registry, mobile budget cards, `AnimatedBottomSheet`, `AdaptiveSelect`, and `AdaptiveDateField` are shared components. Future adaptive popup dialogs must build on `AnimatedBottomSheet` rather than introducing another phone overlay pattern. Page-specific data fetching remains in page features through TanStack Query.

The following decisions are deliberately still open:

- Final brand icon artwork.
- Exact Slack return deep link and fallback behavior.
- Location of the secondary sign-out action.
- Tablet and desktop navigation adaptation.
- Full success, warning, and informational status palette.
- Dark mode.
