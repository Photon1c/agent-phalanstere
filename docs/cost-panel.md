HANDOFF: Cost visualization center panel — per-model bars

Purpose: One glance answers "who is eating the communal snacks" — by model, not by resident. Model-level aggregation is deliberate: it governs routes and tiers (the builder-policy question) without turning into resident surveillance. Audit the meter, not the person.

Layout

Center panel (modal or dedicated tab alongside Memory), titled House Ledger.
Horizontal bars, one per model actually used in the selected window, sorted descending by cost. Each bar: model name, provider, total cost, call count, token totals (input / cached / output+reasoning on hover or expand).
Two sections, never merged: Residents (top) and Builder/OpenCode (below, visually distinct — different hue, labeled "Builder — fridge access monitored"). Subscription note ($5/mo Muse Code) as a fixed footer line, not a bar.
Free models (Big Pickle, local Ollama, DeepSeek free) shown with zero-length bars and "$0.00 — free" label. Their presence matters: the panel should celebrate what's not costing.
Log/linear toggle: linear by default, but with Claude-tier spend next to DeepSeek fractions-of-a-cent, linear bars will make cheap models invisible. Log scale option, clearly labeled, so both stories are tellable.
Time window filter: today / 7 days / 30 days / all-time, reusing the existing hour-filter drill-down data.
Cap markers: daily/monthly cap lines on the totals header, 50/80/100% warning colors consistent with existing budget bars.
Tier badges: each model bar tagged Free / Cheap / Premier per builder-model-policy tiers; premier builder bars get a violation flag only if they appear **on/after `policyEffectiveDate` (2027-01-01)** without approval. Premier bars whose rows all predate the policy get a neutral `Pre-policy` grandfathered badge (never red, never counted as violations) and the route label `OpenCode builder via operator API key — pre-policy` — audit the meter and configuration, not the model. Approved post-policy premier bars show `Approved`.
Basic Run indicator: when Basic Run is on, panel header shows it, and bars reflect actual routed model (deepseek-flash), not canonical resident model — the panel shows what was eaten, not what was on the menu.
Data rules

Source: existing resident ledger + builder ingestion (/api/builder-usage), deduped by session ID. Estimates labeled as estimates unless provider-billed amount exists.
No message text, no keys, no account IDs — aggregates only, same as drill-down.
CSV export button matching existing ledger export.
Acceptance checks (mocked)

Seeded ledger with Spark builder spend + DeepSeek resident spend + free Big Pickle calls renders three bars in correct sections, sorted, free bar at $0.00.
Log toggle rescales without changing totals.
Basic Run meeting calls aggregate under deepseek-flash, not canonical models.
Premier builder bar without approval shows violation flag.
Seeded pre-policy Spark row (2026-12-31) shows grandfathered `Pre-policy` badge + route attribution, no violation; post-policy (2027-01-02) unapproved Spark row shows violation; approved post-policy Spark row shows `Approved`.
Design note for the archive: the panel's unit is the model, because the policy question is always "which tier ate this?" — never "which resident should be shamed." Clio keeps the ledger; nobody watches Woolly.
