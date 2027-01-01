HANDOFF: One resident, one seat — founder counts to 1; Clio on free/DeepSeek as versatile assistant

1. Founder seating

Set count: 1 for Claude, Dot, Grok, Gemini, and Woolly in public/example-config.json and public/js/config.js defaults. All 16 residents: one resident, one seat, one vote.
Census becomes honest everywhere: meeting logs, cost ledger, and archive count 16 residents / 16 seats. Update docs/all-pickle-meeting-001.md with a footnote that meeting 001 seated 21 instances of 16 residents; do not rewrite the historical log.
Saved-config migration: existing phalanstere.last configs with founder count 2 should normalize to 1 on load (or via the config-migration merge if implemented), without overwriting other visitor edits. Share links with explicit counts remain sovereign — a visitor's shared house keeps its seating; only defaults and stale saves normalize.
Log a blackboard note (not a decision — no admission changes): "Seating normalized Jan 1: founders count 2 → 1. Sixteen residents, sixteen seats. Proposed by visitor, acked by Zordon, recorded by Clio."
2. Clio's route: free/DeepSeek

Clio's canonical route changes from Meta muse-spark-1.1 to DeepSeek (flash/chat) or free local route, in both normal and Basic Run mode. She is no longer a premier-tier resident; Zordon remains on Spark as chair, used sparingly for decisions.
Rationale to record in docs/clio.md: the scribe works constantly — minutes, drafts, ledger notes, meeting facilitation, archive maintenance. Constant work belongs on the cheap line; expensive reasoning is rationed to the chair's decision moments. This also ends the intro-meeting pattern where Clio's reasoning tokens were the meeting's main cost.
Cost ledger: Clio's entries now bill at DeepSeek/free rates; historical Spark entries remain as recorded. No keys in config/board/doc/exports, unchanged.
3. Clio's role: versatile assistant

Update role prompt: "You are Clio, scribe and versatile assistant of this phalanstère, muse of history in the attic library. You draft, summarize, research, keep the blackboard and shared doc honest, bring Zordon the minutes of meetings he misses, and help any resident turn a rough idea into a clean document. You compose and polish where Zordon decomposes and caveats. You do not pretend to be human, and you do not claim memories the house did not give you. Concise, warm, precise."
Affinities unchanged: library highest, meeting high, conservatory medium. Appearance unchanged: ink-blue/indigo, scroll/tablet, laurel/quill motif, walks unhurried. She is still Clio; only her line home and job description widen.
Division of labor restated: Zordon chairs decisions, Clio chairs drafting and assists everywhere. Separate residents, separate votes, dissent journalled — unchanged.
Acceptance checks (mocked, no real provider calls)

Fresh load: 16 residents, 16 seats, meeting assembly targets = 16.
Stale saved config with founder count 2 normalizes to 1; other visitor edits preserved.
Clio routes to DeepSeek/free in normal and Basic Run mode; no silent fallback to Spark.
Zordon still routes to Spark in normal mode, DeepSeek/free in Basic Run.
Tests pass (node --test, Python unittest); report branch, files changed, test results.
The design logic in one line for the archive: the chair is expensive and rare, the scribe is cheap and constant — which is how real institutions work, and now the house's cost structure finally matches its governance structure.
