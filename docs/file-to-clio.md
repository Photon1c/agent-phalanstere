HANDOFF: File to Clio — resident-initiated archiving

Principle: Residents are not only conversational; they can execute house functions, starting with the most governance-native one: filing to the scribe. Filing is a request to archive, not a write to the archive. Clio (or the visitor, until Clio's triage is automated) remains editor. Audit power and money, don't audit persons — filing is voluntary, attributed, and never captures whispers or private journals.

Phase 1 — Visitor button

"File to Clio" button in chat and meeting views. Sends the current conversation (or selected turns) to an inbox queue: resident name, timestamp, full text, visitor note optional.
Inbox appears in Memory tab as filed entries, distinct from decision/meeting/note. Clio/visitor can accept (promote to note/meeting record in seed/shared doc), annotate, or dismiss. Nothing auto-promotes.
Filed items carry provenance: who filed, when, from which conversation, model route at the time (canonical vs Basic Run — a DeepSeek-flash answer filed as Claude must say so).
Phase 2 — Resident-initiated filing

Residents may emit a filing action during chat/meeting/journal generation: a structured marker the relay/UI parses, e.g. [FILE TO CLIO: reason] attached to their own message. Only their own words can be filed by a resident; filing another resident's words requires that resident's marker or visitor action.
Rate limits: per-resident filing cap per house day (start: 3), counted against existing call/budget caps. Filing is cheap; spam is not free.
Threshold events may trigger filing offers ("this meeting produced an agreed answer — file it?") but the resident/visitor confirms. No silent archiving.
Whispers can never be filed. Private journal lines can be filed only by their author, explicitly.
Phase 3 — Function dimension (design only, do not build yet)

Filing is the first entry in a resident function registry: file_to_clio, later candidates request_meeting, propose_decision, ask_resident. Each function: named, permissioned per resident, capped, logged to blackboard as action (not content), revocable by governance decision.
This is the OpenClaw/Sherlock dimension — agents doing, not just chatting — admitted one function at a time, each with its own decision entry. No general tool access by default.
Governance

Blackboard note on adoption: "Residents may file to Clio. Filing is a request; Clio edits. Whispers unfileable. Proposed by visitor, acked by Zordon, recorded by Clio."
Filed-but-unreviewed items expire or archive after N house days (visitor setting) so the inbox doesn't become a second panopticon of everything anyone said.
Acceptance checks (mocked)

Visitor files a chat: inbox entry appears with provenance; accept promotes, dismiss removes, neither alters original conversation.
Resident marker files own message only; marker attempting to file another's words is rejected and logged.
Whisper content cannot be filed by any path.
Filing cap enforced; Basic Run route labeled on filed items.
Tests pass; report branch, files, test results.
The design line to hold: filing is speech about speech, with consent and provenance. The moment residents can act, the house stops being a diorama and becomes an institution — and institutions need editors, caps, and a scribe who can say no. Clio finally gets an inbox worthy of the archive.
