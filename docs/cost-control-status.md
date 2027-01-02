# Cost control — implementation status

Implements the follow-ups in `docs/cost-control.md`.

## What is wired

- **Resident ledger (Phalanstère):** Clio/Muse and Zordon shown separately with provider, model, input/cached/output tokens, estimated/actual cost, visit/day/30d totals. Muse Spark estimate rates are used only when the provider does not return a billed amount.
- **Builder/OpenCode ledger (separate):** Local relay `GET /api/builder-usage` reads `~/.local/share/opencode/opencode.db` read-only (`session_v2`) and returns session task/handoff, model, input/output/reasoning/cached tokens, actual USD cost, and timestamp. Never returns keys, account IDs, or credentials. The browser auto-syncs once when the local relay (`127.0.0.1:8808`) is running, and has a **Sync OpenCode sessions** button in the cost dashboard. Manual/imported builder entries are also supported.
- **Dedupe:** OpenCode sessions are keyed by `id`, so resync/reload never double-counts.
- **Blackboard threshold alerts:** 50/80/100% cap crossings for resident and builder daily/monthly spend post a `cost` note to the blackboard and toast the visitor (no silent overruns). Alerts are one-shot per threshold and never include keys/credentials.
- **Hard cap pause/approval:** At builder hard cap, builder ingestion/entry is paused and the dashboard shows **PAUSED at hard cap (approval required)** plus **Approve builder over hard cap** and **Clear builder approval** buttons. Approval is local and logged to the blackboard.
- **Per-message drill-down:** Local relay `GET /api/builder-usage/detail?days=2&top=10` reads `session_message` read-only and aggregates cost/tokens by model, day, and hour plus the top paid calls (timestamp, session task, model, input/output/reasoning/cached tokens, cost). Only numeric aggregates and session titles are returned — never message text or credentials. The cost dashboard's **OpenCode token drill-down** panel lets the visitor pick a 2/7/30-day window, load the detail, and filter top paid calls by hour. `local/opencode-usage.py` prints the same breakdown from the terminal.
- **Builder model-tier gate (`docs/builder-model-policy.md`):** Free/cheap allowlist, premier-tier blocklist, `$0.05` manual entry / `$2.00` relay session ceilings, editable policy panel, tier exception approval (logged to blackboard), and tier/violation columns in the ledger, drill-down, CSV and terminal view. Applies only to builder usage; residents are unaffected. External OpenCode CLI hard-blocking still requires an OpenCode-side hook.
- **Grandfathering corrective fix (`docs/cost-panel-response.md`):** `policyEffectiveDate: '2027-01-01'` in the tier check — pre-policy builder rows render with a neutral `Pre-policy` badge and route label `OpenCode builder via operator API key — pre-policy` instead of a violation flag, and are recorded (not blocked) at ingestion; only post-policy unapproved premier rows are violations. Applied and verified on `main` in commit `f78cc96` (`npm test`: 103 pass, 0 fail; `python3 -m unittest`: 14 pass, 0 fail).
- **CSV export:** Resident and `builder_opencode` rows in one CSV, including cached input tokens, builder tier and policy violations; no credentials.
- **Subscription separation:** Muse Code flat `$5/month` shown as a note, separate from metered API estimates.

## Scope note

The static Phalanstère app meters and gates its own builder ledger/ingestion. Hard-blocking the external OpenCode CLI itself at the cap requires an OpenCode-side hook/permission check; that is not enforced by the browser page.

## Acceptance checks (mocked, no real provider calls in tests)

- `npm test` (`node --test`): resident/builder ledger separation, hard-cap pause/approval, relay ingestion dedupe and privacy, drill-down detail load.
- `npm run test:local`: relay `/api/builder-usage` and `/api/builder-usage/detail` read only non-sensitive session cost/token fields and enforce host/origin checks.
