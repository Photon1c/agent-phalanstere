# Upgrade 3: Blackboard, turn-taking, side channels, tools

Implements Zordon's reflection in `docs/zordon-reflection.md`:

> 1. Memory that sticks. 2. Turn-taking. 3. Side channels. 4. Tools and limits.

## Design

**1. Memory that sticks (blackboard)**
- `public/js/memory.js`: per-house-seed `localStorage` keys `phalanstere.memory.<seed>` (capped 100) and `phalanstere.doc.<seed>`.
- Types: `decision`, `meeting`, `note`. Auto-logged when a meeting ends: `Meeting: Q → agreed answer`.
- Visitor can add notes via Memory tab. Decisions persist across reloads and are injected into each agent's system context (last 8) alongside personal journals.
- Shared doc = one writable text file, also persisted.

**2. Turn-taking (token / queue)**
- Global speaking token: `currentSpeaker` + `speakQueue` in `main.js`.
- `requestSpeak(agent)` / `releaseSpeak(agent)` — only one resident holds floor; others queue.
- Visual: `tag.speaking` gets green background + glow. Toast shows queue.
- Prevents 5 residents talking at once; respects `busy` flag.

**3. Side channels (whisper)**
- Agent card now has **Whisper** button. `talk(a, text, { private: true })` sends only to that resident, bypasses token queue and does NOT log to blackboard.
- Public chat still logs a short note to board (source for memory).

**4. Tools and limits / governance**
- Tools: blackboard + shared doc + speaking queue visible in Memory tab.
- Limits: existing budget/rate caps + memory capped at 100 entries / 20KB doc.
- Governance: adding a resident requires a blackboard decision entry (social norm). Implemented as:
  - UI hint in Residents panel: "Adding a roommate? Log a decision first."
  - `docs/governance.md` documents rule: any resident addition must have a prior `decision` on board with author, and doc updated.
- Journal + memory + doc all included in system context so Zordon can reference Tuesday decisions on Wednesday.

## Files changed
- `public/js/memory.js` (new)
- `public/js/main.js` (token, whisper, board, doc, context injection)
- `public/index.html` (Memory tab, CSP already allows api.meta.ai, green speaking CSS)
- `tests/memory.test.js`
- `docs/governance.md` (new)
- `docs/upgrade-3.md` (this file)

## Acceptance
- Reloading keeps blackboard decisions.
- Two residents cannot speak simultaneously; queue works, green `.speaking` tag shows holder.
- Whisper sends only to target, not to board.
- Meeting agreed answer auto-appears on board.
- No provider keys in board/doc; old configs still load.
- `node --test` and Python tests pass.

## Future
- Private rooms (studio knock already exists) could be expanded to true private channels.
- Doc could become CRDT for multi-tab editing.
- Budget display already in footer; could add per-tool cost.
