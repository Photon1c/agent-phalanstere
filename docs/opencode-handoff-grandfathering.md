# HANDOFF (OpenCode): Apply pre-policy grandfathering fix to House Ledger

**Read first:** `docs/cost-panel-response.md` (the bug report), `docs/cost-panel-grandfathering.patch` (staged code change), `docs/builder-model-policy.md` § "Historical spend — grandfathering", `docs/cost-panel.md`.

## Problem

927d323 auto-syncs the 7-day OpenCode drill-down and feeds per-model aggregates into the House Ledger Builder bars. The Muse Spark builder bar ($49.21, Dec 31 2026 – Jan 1 2027) shows a red premier-tier **VIOLATION**, but that spend predates the builder-model policy (`policyEffectiveDate: 2027-01-01`) and came from the operator installing Muse Spark into OpenCode on a metered key — OpenCode selected it as builder. Flagging it is retroactive and blames the model for a configuration choice. The ledger should be a historian, not a prosecutor.

## Task

Apply `docs/cost-panel-grandfathering.patch` in the repo root (parent of `docs/`; this handoff lives in `docs/`, the app code does not). The patch touches:

| File | Change |
| --- | --- |
| `public/js/lines.js` | `policyEffectiveDate: '2027-01-01'` on `DEFAULT_BUILDER_POLICY` (preserved by `getBuilderPolicy`/`setBuilderPolicy`); `builderPolicyEffectiveMs()` + `isBuilderPrePolicy()`; `builderPolicyCheck()` returns `prePolicy`/`grandfathered` with empty `reasons` for pre-policy rows, so they are recorded — never blocked by `canRecordBuilderUsage`/`ingestBuilderUsagePayload`/`syncBuilderUsageFromRelay`; `recordBuilderUsage()` stores `prePolicy`/`grandfathered`. |
| `public/js/cost-panel.js` | Builder buckets track `grandfathered` vs `hasPostPolicyPremier`; bar gets `grandfathered` + `routeLabel: 'OpenCode builder via operator API key — pre-policy'` only when every premier row is pre-policy; neutral `Pre-policy` badge in `tierBadgeHtml()`; route label + `hl-row-prepolicy` in `renderModelBar()`; violations count excludes grandfathered bars. |
| `public/index.html` | `.hl-prepolicy`, `.hl-row-prepolicy`, `.hl-route-label` styles (neutral slate, never red). |
| `public/js/main.js` | Terminal view appends `PRE-POLICY (grandfathered)` / `APPROVED`; CSV export appends `pre_policy` marker instead of a violation. |
| `tests/cost-panel.test.js`, `tests/cost-ledger.test.js` | New three-case coverage (below); pin existing blocked/premier cases to a post-policy instant (`2027-01-02`) instead of `Date.now()` so the suite is wall-clock deterministic. |

Apply by matching each patch section's context lines (hunk headers omit line counts; add counts if you want `git apply`). Do not re-derive the design — the patch is the design.

## Rules (do not violate)

1. **Violation = post-policy + unapproved.** A premier builder row at/after `2027-01-01T00:00:00Z` without an approved tier exception still flags red, still blocks at ingestion, still counts.
2. **Pre-policy = grandfathered.** Timestamped before the effective date: visible, audited, in totals/capitalization, neutral `Pre-policy` badge, route label `OpenCode builder via operator API key — pre-policy`, zero violations, never blocked.
3. **Mixed bucket:** any post-policy unapproved premier row in a model bucket makes the bucket a violation; grandfathering only when all premier rows are pre-policy.
4. **Residents untouched.** Builder policy never applies to Clio/Zordon resident ledgers.
5. **Privacy unchanged.** Aggregates only — no API keys, account IDs, message text, or credentials in UI, board, docs, or CSV.

## Acceptance (run all, paste output)

```sh
npm test
```

Must include and pass:

- Seeded pre-policy Spark row (`2026-12-31`) → `grandfathered: true`, no `VIOLATION`, no `hl-row-violation`, HTML contains `Pre-policy` and `OpenCode builder via operator API key — pre-policy`.
- Post-policy unapproved Spark row (`2027-01-02`) → `violation: true`, HTML contains `VIOLATION`.
- Approved post-policy Spark row → `approvedException: true`, HTML contains `Approved`.
- Ingestion: pre-policy premier payload records grandfathered (`ok: true`, `violations: []`); post-policy premier payload still blocked with `premier_model`.
- Existing suites stay green (seeded three-bar ledger, log toggle, Basic Run aggregation, dedupe/window/hour filters, drill-down byModel bars, hard-cap pause/approval, relay dedupe/privacy).

## Context for the archive

DeepSeek's capitalization follow-up (`docs/capitalization-and-value-ledger.txt`) already tells the $49.21 story correctly as audited history. This fix makes the live panel tell the same story. When done, note the landed commit in `docs/cost-control-status.md` and delete nothing in `docs/cost-panel-response.md` — it is the audit trail for why the rule changed.
