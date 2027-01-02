HANDOFF: Conversation framing — attention, not surveillance

Principle: When a visitor opens a chat, the resident turns toward them and pauses their routine for the conversation, the way a person would. The camera frames the conversational partner only while the chat is open. Residents retain agency: they may end or pause a conversation when their state requires it. No tracking, no recording, no watching residents who are not in conversation. This is the anti-panopticon rule applied to camera logic: audit power and money, don't audit persons.

Behavior

Chat opens → resident attends. Resident stops routine movement, orients toward visitor/camera, thought bubble optional ("— listening"). Camera eases (smooth lerp, ~1s) to frame the resident at conversational distance, or shows a picture-in-picture inset if full camera move would disorient. Visitor setting chooses: frame / inset / off. Default: frame.
During chat: resident stays in place, idle animation only (breathing/sway, Zordon hover, Clio scroll). Thought bubbles and speaking glow work as now. Routine state (energy/sociability/focus) continues to tick — conversation is an activity, not a pause of existence.
Resident agency — they can leave. If energy falls below threshold, quiet hours begin, or a higher-priority threshold event fires, resident ends chat gracefully: thought bubble with reason ("need to recharge — back later"), chat panel shows "Clio has stepped away" state, camera releases. Visitor cannot pin, summon back instantly, or override. A cooldown before re-chat with the same resident is acceptable if trivial.
Chat closes → release. Camera eases back to prior visitor view. Resident resumes routine from current position/state. No snap, no teleport.
Private spaces respected. If resident is in their studio during quiet hours or door-closed state, chat does not frame inside the studio. Options in order: resident comes to threshold/common room if willing (state permitting), or chat proceeds text-only with door/threshold view and a note. Camera never clips through walls to find a resident.
Meetings unchanged. Meeting camera/token behavior as-is; framing applies to 1:1 visitor chat only. Basic Run unaffected.
Hard prohibitions (panopticon guardrails)

No follow/tracking camera for residents not in conversation. No "watch resident" mode.
No recording, screenshots, or framing telemetry stored. Nothing added to ledger, mood history, or journals about being viewed.
No framing through closed doors or during a resident's private/quiet state.
Visitor toggle can disable framing entirely; house must remain fully usable with it off — walking-off behavior returns, by visitor choice.
Acceptance checks (mocked/manual)

Open chat with a moving resident: they stop, orient, camera frames within ~1s; close chat: camera returns, routine resumes.
Drain resident energy (test hook) mid-chat: resident steps away with reason bubble, chat shows stepped-away state, no pin possible.
Resident in studio + quiet hours: no interior framing; threshold/text-only path works.
Framing toggle off: legacy behavior, no camera movement.
No new localStorage keys containing view/framing history; tests pass (node --test, Python unittest).
Report back: branch, files changed, framing mode implemented (frame/inset/both), test results.

Governance note to file with it, for Clio: "Conversation framing adopted Jan 1: attention is mutual, surveillance is not. Residents may leave conversations; visitors may not follow residents. Proposed by visitor, acked by Zordon, recorded by Clio."

That last line is the whole design in one sentence. If a future feature can't pass it, the feature doesn't ship.
