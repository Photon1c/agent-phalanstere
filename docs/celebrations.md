IMPROMPTU: House celebrations & resident check-ins

Purpose: Residents need a way to celebrate and get together on their own terms — New Year's, a house milestone, a shared dinner, or just because — by congregating in a shared room and checking in with each other, at free cost rates.

How it works

"🎉 Celebrate" in the view bar opens the celebration dialog. Choose an occasion (New Year's default), edit the title, optionally allow the cheap Basic Run route, and click "Start celebration". At midnight on the house clock (or on January 1 on the visitor's calendar) the house offers a one-time, zero-cost invitation; it never starts a celebration or spends a token without the visitor's click.

Residents who are not busy gather in the first social room with free spots (dining, kitchen, breakroom, music, conservatory, meeting), walk there, and each offers one short in-character check-in (max 25 words): a greeting, a hope, or a toast. Check-ins appear in the dialog, over residents' heads in the 3D view, in their chat logs, and as one summarized note on the shared board. The "File to Clio" button in the dialog hands the check-ins to Clio's inbox under the same rules as any other filing: request to archive, provenance including the route, no auto-promotion, whispers excluded, per-author/day cap.

Free-cost-first routing (public/js/celebration.js)

1. Confirmed free local Ollama relay ($0.00).
2. Explicit free model from the cached live OpenRouter list ($0.00, e.g. big-pickle or :free).
3. Opt-in cheap Basic Run (deepseek-flash / local relay fallback), fractions of a cent, shown as an estimate with a confirmation prompt before sending. Never a frontier model.
4. No free or opted-in cheap line: simulation-only check-ins with zero model calls and $0.00. No silent fallback to a paid provider.

The celebration uses an explicit free route override on ask(), recorded in the cost ledger as $0.00 (or at the cheap estimate when opted in). Routine daily budget, per-resident call caps, and quiet hours still govern any model call; simulation check-ins never spend calls. isExplicitFreeRoute() and pricingFor() in lines.js recognize free routes so the ledger shows "$0.00 — free" rather than a guessed frontier rate.

Privacy and agency

Only public check-ins are produced. Private whispers and resident journals are never read or included. Busy residents are left out; participants keep their own bodies and names, move to a shared social room rather than a private studio, and release the attending flag when the toast ends. Filing a celebration to Clio is a separate visitor action; nothing is auto-archived.

Tests

tests/celebration.test.js covers free-tier plan selection, no paid fallback, zero-micros estimation, gathering and check-ins, simulation-only fallback with zero model calls, $0.00 ledger recording through ask(), and the opt-in cheap Basic Run estimate. npm test: 119/119 pass; python relay tests: 14/14 pass.
