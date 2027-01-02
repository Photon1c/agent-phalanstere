# Builder Model Policy — Free/Cheap Tier Only for OpenCode

**Status:** Implemented in page + local relay ingestion (January 1, 2027); corrective grandfathering fix specced 2027-01-01 (see `docs/cost-panel-response.md` and `docs/cost-panel-grandfathering.patch`)
**Context:** `docs/capitalization-and-value-ledger.txt` records **$49.205662** of `meta/muse-spark-1.1` (Muse Spark) builder spend incurred through OpenCode while developing Agent Phalanstère (728 assistant calls, 98.3% cache hit, $41.7627 of it cached input). That was **builder** expenditure, not resident spend, and it came from OpenCode's model selection — not from Clio/Zordon living in the house. The policy below prevents a recurrence.

## Principle

**An invited builder (OpenCode) uses free or cheap models only. Premier frontier / expensive-tier models are reserved for human-directed, explicitly approved work and are never the default builder tier.**

The house already separates residents from builders in the ledger and caps both. This adds a *model-tier* gate on top of the *spend* gate: even within a daily/monthly dollar cap, a single frontier-tier model can exhaust the budget, so the model itself must be governed.

## Tier Definitions

| Tier | Examples (as seen in OpenCode telemetry) | Builder Access |
| --- | --- | --- |
| **Free / zero-billed** | `opencode/big-pickle`, `opencode/deepseek-v4.1-flash-free`, local Ollama (`llama3.2`, `qwen2.5:7b`, `qwen3:0.6b`, `woolly`) | **Allowed by default** |
| **Cheap / capped** | `deepseek-chat` / DeepSeek direct, OpenRouter free or sub-cent routes (`qwen/qwen-2.5-72b-instruct`, `z-ai/glm-4.5-air:free`, MiniMax-M4 low-cost), local Ollama | **Allowed** under builder per-call ceiling |
| **Premier / expensive** | `meta/muse-spark-1.1`, Claude/GPT/Gemini/Grok frontier tiers, Perplexity/Sonar ($17/mo), DashScope Qwen direct ($20/mo) | **Blocked by default** — requires explicit visitor approval *and* a raised cap |

`docs/openclaw-report.md` already holds Perplexity/Sonar, Qwen direct, Kimi, Cohere and Mistral on the waiting list for cost/security/pricing reasons. The builder policy extends that discipline to *model selection*, not just *resident admission*.

## Historical spend — grandfathering (corrective fix)

The $49.21 Muse Spark builder spend (Dec 31, 2026 – Jan 1, 2027) predates this policy, so flagging it as a violation is retroactive. The ledger is a historian, not a prosecutor:

- **Effective date.** `DEFAULT_BUILDER_POLICY` carries `policyEffectiveDate: '2027-01-01'`. A builder row timestamped before that date is **pre-policy / grandfathered**: visible, audited, and counted in totals and capitalization, but never a violation, never blocked at ingestion, and never counted in violation totals.
- **Violation means post-policy + unapproved.** Only a premier builder row on/after `policyEffectiveDate` without a visitor-approved tier exception (and raised cap where applicable) is a violation.
- **Route attribution, not model blame.** Grandfathered premier bars carry the label `OpenCode builder via operator API key — pre-policy`. The operator installed the model into OpenCode on a metered key and OpenCode selected it; the audit targets the meter and configuration, not the model.
- **Mixed buckets.** If one model bucket contains both pre-policy and post-policy unapproved premier rows, the bucket shows the violation (the post-policy part offends); grandfathering applies only when every premier row in the bucket is pre-policy.

## Required Controls

1. **Builder model allowlist (page + relay).** `public/js/lines.js` defines `DEFAULT_BUILDER_POLICY` (including `policyEffectiveDate`) and the cost dashboard exposes an editable **Builder model-tier policy**: permitted free/cheap prefixes, blocked premier prefixes, and `enforce` toggle. `syncBuilderUsageFromRelay`, `ingestBuilderUsagePayload` and the manual builder form all check it; violating **post-policy** rows are blocked (with a blackboard `cost` note on manual entry) and marked with tier/violations in the ledger table, drill-down, CSV export and terminal view. Pre-policy rows are recorded grandfathered, never blocked. Resident Clio/Zordon calls are unaffected.
2. **Per-call / per-session cost ceilings.** Default `$0.05` per manually recorded builder entry and `$2.00` per synced OpenCode session. Exceeding either is a `over_cost_ceiling` violation blocked from ingestion even if the daily cap has room; blocked session IDs are remembered to avoid repeated re-counting and are cleared on approval.
3. **Threshold alerts + hard-cap pause (existing).** 50/80/100% warnings, blackboard `cost` notes, and builder pause/approval at the hard cap remain in force.
4. **No frontier defaults in builder config.** Builder handoffs and presets must name a free/cheap model; the relay never substitutes a premier model for a builder route and excludes free models only from *visitor chat* model lists (`public/js/lines.js`), never from builder work.
5. **Privacy unchanged.** No API keys, account IDs or billing credentials in the policy, dashboard, blackboard, shared doc, presets, or CSV exports. The relay reads OpenCode's database read-only and returns aggregates/titles only.
6. **Auditable attribution.** Builder spend is attributed by OpenCode session/task and model, deduped by session ID, never folded into Clio's or Zordon's resident ledger.

## Enforcement Boundary

The static Phalanstère page can gate its own ledger, UI, presets and local relay ingestion. **Hard-blocking the external OpenCode CLI from selecting `meta/muse-spark-1.1` requires an OpenCode-side hook or permission check** (model allowlist / pre-tool-use cost check). That hook is the next integration step; until it exists, the page's policy is advisory for external CLI execution and enforced for everything Phalanstère ingests or initiates.

## Acceptance Checks (mocked, no real provider calls)

- Ingesting a **post-policy** builder session on `meta/muse-spark-1.1` produces a tier-violation flag, blackboard alert and blocked row; ingesting `opencode/big-pickle` or a cheap DeepSeek model under the per-call ceiling succeeds.
- Seeded **pre-policy** Spark row (before `2027-01-01`) shows a neutral `Pre-policy` grandfathered badge plus route label `OpenCode builder via operator API key — pre-policy`, with no violation flag and no red row; **post-policy unapproved** Spark row shows the violation flag; **approved post-policy** Spark row shows the `Approved` badge.
- Resident Clio/Zordon usage on `muse-spark-1.1` is unaffected by the builder policy (separate ledgers, separate rules).
- CSV export and terminal view contain no credentials and mark tier violations explicitly; pre-policy rows export as `pre_policy`, not as violations.
