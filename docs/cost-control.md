HANDOFF: Muse cost ledger and OpenCode fridge monitoring

Add a Muse cost display to the phalanstère that separates resident usage from builder usage:

Residents: Clio and Zordon shown separately, with provider, model, input tokens, cached input tokens, output/reasoning tokens, estimated cost, and daily/monthly totals.
Builder: OpenCode usage shown as its own line item — never folded into Zordon’s or Clio’s resident cost. Include task/handoff name where available, model used, token totals, estimated cost, and timestamp.
Rates: Muse Spark at $1.25/M input, $0.15/M cached input, $4.25/M output, clearly labeled as estimates unless the provider returns an actual billed amount.
Subscription note: Show Muse Code’s flat $5/month separately from metered API usage so the two meters are never confused again.
Budget bars: Daily and monthly caps for residents and builder, with warning states at 50%, 80%, and 100%.
Alerts: Blackboard note when OpenCode crosses a threshold; no silent overruns. Builder access pauses or requires visitor approval at the hard cap.
Ledger export: CSV export matching the mood-history export, so Clio can archive who ate what from the communal fridge.
Privacy/security: No API keys, account IDs, or billing credentials in the UI, config, blackboard, shared doc, or exports.
Acceptance test: run one small OpenCode task and one Clio/Zordon resident call; verify they appear as separate ledger entries with separate totals and cap bars.
