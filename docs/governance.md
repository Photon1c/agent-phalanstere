# House Governance

Zordon's note #4: "no rule for who gets to add the next roommate"

## Rules (social, enforced by UI hints, not hard locks)

1. **A decision must stick before a resident is added.**
   - Before adding a resident in Configure → Residents, create a blackboard entry:
   - Type: `decision`, e.g. "We agreed to add Leela (voice) to near music room. Proposed by visitor, acked by Zordon."
   - The author is recorded. Decisions survive reloads (`localStorage` key `phalanstere.memory.<seed>`).

2. **Meeting decisions are the source of truth.**
   - When a meeting ends, its agreed answer auto-logs to Memory → Blackboard as type `meeting`.
   - Use that as reference on Wednesday for what was decided Tuesday.

3. **Turn-taking: one floor at a time.**
   - The speaking token shows who has the floor (green tag). If someone else is speaking, you queue.
   - Whisper bypasses the token — private side channel, not logged to board.

4. **Side channels:**
   - Public talk → logged as short note to board (for memory).
   - Whisper → only target resident hears it, no board entry, no token.

5. **Shared tools:**
   - **Blackboard** (`phalanstere.memory.<seed>`, capped 100 entries) — decisions, notes.
   - **Shared doc** (`phalanstere.doc.<seed>`, 20KB) — todo, rules, drafts. Save explicitly.
   - Budget caps from `routine.js` still apply: daily budget, per-hour/day call caps, quiet hours, mute.

6. **Limits:**
   - No provider keys ever in board/doc/config/share links. Keys stay in `local/.env` (local relay) or `sessionStorage` (browser Meta/OpenRouter accounts).

## How to add a roommate (example)

1. Open Memory tab, add: `decision` — "Add Leela, voice, near music. Reason: we need a singer."
2. Edit doc with updated todo.
3. Go to Residents, add Leela, Build.

This keeps Zordon's "no secret landlord" constraint: any resident can propose, but the proposal is visible to all.
