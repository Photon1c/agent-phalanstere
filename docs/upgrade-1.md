HANDOFF: Autonomous resident routines for agent-phalanstere

Context: Residents currently only respond to chat. Goal: give them an autonomous daily routine so the house lives between messages, without runaway LLM cost. Work on a new branch; do not expose the local relay beyond 127.0.0.1; keys stay in local/.env only, never in config/share links/presets. Run existing tests (node --test, python -m unittest discover -s tests -p "test_*.py") before and after; add tests for new logic using mock providers only — no real keys, no real provider calls in tests.

Design principles

Simulation first, LLM last. Most ticks are pure state updates and movement. An LLM call happens only on a threshold event (intention formed, resident collision, scheduled event, visitor addressed).
Everything budgeted. A per-house-day token/cost cap and per-resident rate limit; when the budget is spent, residents keep simulating silently. Surface spend in the existing cost meter.
Visitor controls: autonomy on/off, quiet hours, and a mute for resident-initiated messages. Default autonomy ON only when a line/account is connected; otherwise pure simulation with thought bubbles.
Build in this order

Phase 1 — Tick loop + resident state (no LLM)

Add a scheduler (e.g. public/js/routine.js) ticking every 30–60s of house time, pausable, respecting tab visibility.
Per-resident state: energy, sociability, focus, current intention, room affinity weights (derived from role/config, overridable). State decays/recovers by activity and room type.
Movement: residents walk to rooms matching their intention (library, workshop, kitchen, conservatory, studio, etc.), sit/work/wander with simple animation states. Reuse existing building/rooms/agents modules; do not fork the scene graph.
Visible inner state: status line / thought bubble per resident ("in the library, reading, mildly annoyed at the chair"), generated from state templates — no LLM.
Phase 2 — House day phases

A house clock with phases: morning gathering (dining), work blocks (studios/workshop/library), meeting slot, evening (conservatory/music), night (studios, low activity).
Phase + affinity + state jointly pick intentions, so routines diverge per resident instead of uniform milling.
Config: optional routine block in the house JSON (phase lengths, tick interval, budget, quiet hours). Old configs must still load; normalize() validates and ignores key-like fields as today.
Phase 3 — Threshold events (LLM, budgeted)

Events that may spend tokens: (a) two residents in same room with high sociability → short exchange; (b) scheduled meeting-room slot → existing meeting flow (3 residents, chair, agreed answer); (c) resident addresses visitor unprompted, rate-limited, only if visitor has interacted or lingered; (d) end-of-day journal entry per resident (one short call, or template if budget spent).
Every event goes through the existing lines.js routing and cost estimation; show estimated cost before any multi-call event, as the meeting button already does. Refusals keep the existing error-code wording.
Hard stops: daily budget cap, per-resident hourly call cap, global autonomy kill-switch in UI.
Phase 4 — Memory

Per-resident journal: one line per day (worked on, talked to, mood), persisted with presets/local storage on public site, presets/ folder locally. Journal summary (last ~3 days) is included in that resident's system context for chat/meetings, clearly delimited. Cap journal length; provide a clear/reset control.
Acceptance criteria

With no account connected: house animates through a full day cycle, thought bubbles update, zero network calls to providers.
With a mock provider: threshold events fire, respect budget/rate caps, and stop spending when caps hit while simulation continues.
Old example config loads unchanged; new routine block is optional.
Existing Node + Python tests pass; new tests cover tick/state transitions, phase scheduling, budget enforcement, journal persistence.
No change to public-site key handling: visitor keys remain sessionStorage-by-default, sent only to the provider.
Out of scope for this pass: new providers, public-site OpenCode keys, exposing the relay, resident-to-resident private messaging UI, voice.

Report back with: branch name, files changed, test results, and a short note on where the budget/rate-limit constants live so we can tune them.

Reference- Original Muse Converation

autonomous routine is exactly the right next step. Right now the residents are basically chat endpoints wearing little 3D bodies — they exist when spoken to and freeze otherwise. A phalanstère, of all things, should have a daily rhythm. Fourier would insist.

Here's how I'd think about giving them a life between messages, in rough order of payoff:

1. A tick loop with intentions, not constant LLM calls
The expensive mistake would be polling every resident every few seconds. Instead: a lightweight scheduler ticks (say every 30–60 seconds of house time), and each resident has a simple state — energy, sociability, focus, hunger for the library/workshop/kitchen. Most ticks are pure simulation: walk to a room, sit, work, wander. An LLM call only happens when something crosses a threshold: an intention forms ("I want to show the others what I made"), two residents collide in a room, or a scheduled event starts. That keeps the cost meter sane and makes the calls that do happen feel like moments, not noise.

2. A house day with phases
Morning gathering in the dining room, work blocks in studios/workshop/library, a meeting-room slot, evening in the conservatory/music room. Residents have affinities — one gravitates to the workshop, one to the library — so routines diverge naturally instead of everyone milling randomly. Visitors arriving could see, at a glance, that the house is doing something.

3. Resident-initiated contact
The real unlock: a resident can start something unprompted — knock on another's studio, call a meeting of three, leave a note on the board, or address the visitor ("you've been watching the workshop for a while — want to see what we're building?"). That's the difference between a diorama and a household. Needs guardrails though: rate limits, a cost budget per house-day, and a mute/quiet-hours control so autonomy doesn't become spam or a runaway bill.

4. Memory across days
Even a tiny persistent journal per resident — what they worked on, who they talked to, one line per day — would make routines compound. Day three's workshop session references day one's argument in the meeting room. That's when it stops feeling scripted.

5. Visible inner state
Thought bubbles or a small status line ("in the library, reading about Fourier, mildly annoyed at the chair") — cheap, no LLM needed most of the time, and it sells the autonomy more than any animation.
