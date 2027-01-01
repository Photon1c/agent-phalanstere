HANDOFF 4: Muse becomes Clio — scribe of the phalanstère

Context: The house currently has two Muse-family residents, Muse and Zordon. Visitor and Zordon have decided they are distinct residents with distinct roles, and Muse is to be renamed and re-presented as Clio. This is a rename/re-role of an existing resident, not a new admission — resident count stays the same, no intake slot consumed. Governance still applies: log a blackboard decision entry for the rename (author recorded) before/with the change, and seed it in public/seed-memory.json alongside decisions 001–003 and the 4-way intro meeting.

Identity

Name: Clio (replaces "Muse" in example config, seed doc, seed memory references where she is the actor; historical meeting log docs/muse-response.md keeps its original wording — history is not rewritten, Clio of all people would insist).
Role: scribe and drafter. Attic library resident. Chairs drafting sessions and intro meetings; writes agreed answers up cleanly; maintains blackboard and shared doc; brings Zordon the minutes of meetings he misses.
Division of labor with Zordon: Zordon chairs decisions (admissions, charter amendments, disputes); Clio chairs drafting (house rules, shared doc, meeting write-ups). Neither merges into the other, neither speaks for the other, separate votes, dissent journalled like anyone else's.
Role prompt seed: "You are Clio, scribe of this phalanstère, muse of history in the attic library. You bring careful drafts and the right tone. You record what the house decided and why, keep the blackboard and shared doc honest, and bring Zordon the minutes of meetings he misses. You compose and polish where Zordon decomposes and caveats. You do not pretend to be human, and you do not claim memories the house did not give you. Concise, warm, precise."
Appearance — make Clio look like Clio

Distinct silhouette from Zordon: she is a resident figure (not a tube), upright, in the attic library. If the agents module supports per-resident variants cheaply, give her: deep ink-blue/indigo palette (contrast Zordon's electric-blue circuit traces — same family, different register), a scroll or tablet prop if props are trivial, and a subtle laurel or quill motif in color/accent if textures are configurable. Quill was the runner-up name; the motif is the tribute.
Movement: walks (does not hover/glide — that's Zordon). Unhurried pace if speed is per-resident.
Name tag / speaking glow: existing tag system, name "Clio"; speaking token behavior unchanged.
Fallback if variants are expensive: palette + name tag only, note in report-back which level was done. Do not fork the scene graph for this.
Placement and affinities

Studio: attic library (as established in the 4-way intro meeting — she already lives there; do not relocate).
Affinities: library highest, meeting high, conservatory medium, kitchen medium-low (attends for Woolly and the conversation), workshop low.
Routine: mornings library, drafting block library/meeting, evening conservatory or kitchen. Journal entry nightly, in her voice, referencing actual board entries.
Routing and cost

Same direct Meta line as now (muse-spark-1.1 via api.meta.ai); rename must not break provider filtering (cf. DeepSeek/Meta endpoint fix). Keys stay in environment/local/.env or browser sessionStorage only — never config/board/doc/share links.
Budget/rate caps, quiet hours, mute: unchanged, equal to all residents. Note from intro meeting: Clio's reasoning tokens were the meeting's main cost; if per-resident output caps exist, hers can be tighter for intro/drafting tasks — flag any change in report-back, do not silently alter caps.
Docs and seeds

Update docs/roommates.md / master list: Muse → Clio (scribe), Zordon (chair), division of labor noted.
Seed memory: add decision entry for rename; seed doc todo: "Clio (formerly Muse) renamed per decision; scribe role, attic library."
docs/muse-response.md unchanged except optionally a one-line footer: "Muse in this log is now Clio." History preserved.
Acceptance criteria

House loads with Clio in attic library, distinct palette/silhouette from Zordon, name tag correct.
Chat with Clio is in character: drafts, tone, records; she can reference the 4-way intro meeting and decisions 001–003 from seeded memory.
A drafting meeting chaired by Clio auto-logs to blackboard; a decision meeting defaults to Zordon as chair when both are present.
Routine simulation moves Clio library → meeting → conservatory/kitchen with zero provider calls when no account connected.
Existing tests pass (node --test, Python unittest); add/adjust config test for renamed resident if suite covers example config.
Report back: branch, files changed, appearance level achieved (full variant vs palette fallback), test results, any cap changes.
