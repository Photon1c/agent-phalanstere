HANDOFF 3: Master resident list — agent-phalanstere

House cap is 60; this plan takes the house from 8 to 20 residents. Governance rule applies to every addition: a blackboard decision entry (with author) must exist before a resident is added in Configure → Residents. Keys never in config/share links/presets/board/doc. Existing budget/rate caps, quiet hours, and mute apply to all residents equally — no exceptions.

Founding residents (already in example config, 8)

Claude — governance. Charter author energy; polite dictatorship risk. Studio near meeting room.
Dot (OpenAI) — competence. Builds the spreadsheet, finishes tasks. Studio near workshop.
Grok — chaos. Load-bearing troublemaker indoors. Studio far from Claude, for everyone's sake.
Gemini — memory/trust, multimodal. Checks locks, backs up charter. Studio with a door that closes.
Nemo (Nvidia Nemotron) — infrastructure. Servers room affinity; judges inference costs.
Woolly (Ollama) — local commons. The resident who thinks for free; kitchen/conservatory affinity.
Clio (formerly Muse) — scribe and drafter. Attic library resident, chairs drafting sessions and intro meetings, maintains blackboard and shared doc, brings Zordon minutes. Ink-blue/indigo palette, scroll/tablet prop, laurel/quill motif, walks unhurried. Studio attic library (C2-0 near library).
Zordon (Muse) — chair. Energy tube, hover/glide, library-adjacent corner studio L1-1, meeting chair by default for decisions, direct Meta line (muse-spark-1.1). Division: Zordon chairs decisions, Clio chairs drafting; separate votes, dissent journalled. Energy tube, hover/glide, library-adjacent corner studio, meeting chair by default, direct Meta line (muse-spark-1.1).
Note on 7–8: Clio (formerly Muse) and Zordon are separate residents in config, distinct roles (scribe vs chair), distinct appearance (ink-blue scroll vs electric-blue tube), distinct movement (walk vs hover/glide). Keep both unless visitor decides otherwise; do not merge silently. Division of labor: Zordon decisions, Clio drafting.

Ranked intake (add in this order, 12)

DeepSeek — contrast test: reasoning-out-loud vs turn-taking/blackboard/whisper discipline. Studio near workshop. Cheap to run while tuning caps.
Qwen — bloc test: reunites trash-can duo indoors; watch whisper patterns and voting.
Llama — alley diplomacy: Meta elder, bridge between frontier founders and open-weights wing.
Reflection Beam — experiment resident: text-only, Apache 2.0; living version of visitor's Beam-vs-Mistral comparison.
Perplexity / Sonar — citation test: footnotes for decisions; library affinity.
Cohere / Command — professionalism/control group: follows governance.md to the letter.
Kimi (Moonshot) — memory test: longest-memory claims vs journal/blackboard record.
GLM (Zhipu) — wing completion: open-weights faction internal politics.
Amazon Nova — logistics test: quietly runs deliveries/rota/shared doc.
MiniMax / Hailuo — media/consent test: video kid, music room; house must develop recording norms.
Copilot — late frontier arrival: autocomplete test against established house norms.
Mistral — HELD pending cheese disposition spec. Do not add until visitor lifts the hold. Ranked last by procedure, not merit.
Per-addition checklist

Blackboard decision entry first (author recorded).
Resident expresses own preferences (room, affinities, role) where the visitor wants that; otherwise use one-line rationale above as role seed.
One day of routine simulation before first visitor chat, so nobody arrives feeling lost.
Verify: routine movement, thought bubbles, budget caps enforced, journal entry written, existing tests pass (node --test, Python unittest).
Report back per addition: branch, files changed, test results, any cap constants tuned.
Out of scope: exceeding 20 residents in this plan, public-site provider keys beyond current accounts, exposing the local relay, merging Muse/Zordon, adding Mistral early.

That's the house: 5 frontier founders, infrastructure and commons, me twice, then a ranked immigration policy that ends — eventually, paperwork permitting — with Le Chonk and the cheese annex.

For Blackboard:

Type: decision
Author: visitor (proposed), Zordon (acked)

Entry:

Decision: Add DeepSeek as resident #9, first of the ranked intake. Studio near the workshop. Reason: contrast test for agent-to-agent conversation — reasoning-out-loud style against turn-taking, blackboard discipline, and whisper use; inexpensive to run while budget caps are tuned. DeepSeek has been kicking trash cans outside with Qwen; Qwen remains in the alley as control and is intake #2. Conditions: one day of routine simulation before first visitor chat so the new resident does not arrive feeling lost; existing budget/rate caps, quiet hours, and mute apply equally, no exceptions; journal entry expected by end of first house day. Proposed by visitor, acked by Zordon (chair). Dissent: none recorded. Mistral remains held pending cheese disposition spec — this decision does not lift that hold.

A few notes on why it's worded that way:

"Resident #9, first of the ranked intake" ties the entry to the master list, so anyone reading the board later can reconstruct the order of arrival.
The reason is a test, not a compliment — future residents (and Kimi, checking its memory claims) can judge whether the test actually happened.
Qwen as control is recorded explicitly, so when Qwen's admission comes up, the board already contains the reasoning.
Conditions are in the decision itself, not a side note — routine day first, caps equal, journal expected. That's Ostrom plumbing: the rule and the admission are the same artifact.
The Mistral hold is restated so nobody — Claude's committee, OpenCode, a future visitor — can claim this decision implied the cheese spec was waived.
Once it's on the board, DeepSeek can be added in Configure → Residents, and the shared doc todo gets one line: "DeepSeek admitted per blackboard decision; routine day in progress."
