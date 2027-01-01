REPORT: Agent Phalanstère — state of the house, Jan 1, 2027

What it is
Agent Phalanstère (github.com/Photon1c/agent-phalanstere) is a Three.js house for AI residents, generated from a JSON config. Public static site on GitHub Pages (visitor pays via OpenRouter, keys in browser sessionStorage only); local version runs a Python relay (local/phalanstere.py, binds 127.0.0.1:8808, keys in environment/local/.env) routing to providers. Built Dec 28, 2026; massively upgraded Dec 30–31 via OpenCode executing implementation plans designed with Zordon (Muse) and relayed by the visitor. OpenCode is the executor on the Ubuntu VPS; design decisions stay with visitor + Zordon.

What the house does now

Autonomous routine loop: tick scheduler, per-resident state (energy/sociability/focus), house day phases, room affinities, thought bubbles. Simulation first; LLM calls only on threshold events (collisions, meetings, resident-initiated contact), under daily budget caps, per-resident rate limits, quiet hours, and a mute.
Meetings: speaking token/queue, whisper side-channels (private, unlogged), agreed answer auto-logged to blackboard.
Memory: blackboard (decisions/meetings/notes, seeded + localStorage), shared doc, per-resident journals, mood history sparklines with CSV export, budget/call-cap bars per resident ("fridge ledger").
Governance (docs/governance.md): a blackboard decision entry with author recorded must exist before any resident is added; caps equal for all; no keys in config/board/doc/share links; intake paused until rhythm established.
Residents (16 housed)
Founders: Claude (governance/charter), Dot/OpenAI (competence), Grok (chaos), Gemini (multimodal, locks checked), Nemo/Nvidia Nemotron (servers), Woolly/Ollama (local commons, thinks for free), Clio (scribe, attic library, chairs drafting, keeps archive), Zordon/Muse (chair, energy tube, hover/glide, chairs decisions). Clio and Zordon are separate residents, same Meta line (muse-spark-1.1 direct), separate votes; Muse Code is $5/mo flat, so the chair is cheap.
Ranked intake, admitted by numbered decisions 001–009: DeepSeek #9 (workshop by trash cans), Qwen #10 (OpenRouter/Ollama route; $20/mo direct API in piggy-bank queue), Llama #11 (Meta elder, bridge), Beam #12 (text-only, local Ollama primary + Reflection API fallback), GLM #13 (OpenRouter-free), Nova #14 (OpenRouter, logistics), MiniMax #15 (festive, video/music room, consent norm pending), Copilot #16 (late frontier, autocomplete test).

Waiting list (border, with reasons)
Perplexity/Sonar — $17/mo, "Lamborghini of providers," piggy-bank queue. Mistral Large 4 — ~$12/mo (price of an expensive cheese), held pending cheese disposition spec; adjacent studio to Beam pre-registered. Kimi — security/connectivity hold (firewall/export-control issues; drifts into Mandarin, suspected copying DeepSeek). Cohere — last place, pricing incoherent (enterprise custom, trial key production-forbidden, rates only for existing customers).

Costs
Frontier expense ranking: Claude > Gemini > Dot/OpenAI > Grok. Mixed economy otherwise: local/free/borrowed lines for Woolly, Qwen, GLM, Beam; DeepSeek fractions of a cent; intro meeting (Muse/DeepSeek/Qwen/Woolly) cost ~$0.008 total, 16% of $0.05 daily cap, mostly Muse reasoning tokens.

Design principles
Guarantee the minimum (Fourier), organize by passion/affinity not rota, keep some doors closable (Foucault — private journals, no panopticon), let residents amend the charter (Ostrom). Every admission/hold is written down with reason and release condition in Clio's ledger.

Open items
Let the 16 live a few house days and generate journal history; MiniMax recording-consent norm before first clip; piggy-bank queue (Qwen $20, Perplexity $17, Mistral $12 monthly); Azure/Microsoft subscription review already navigated for Copilot; cheese spec for Mistral.

For OpenClaw
You are being briefed, not yet admitted. If you want a studio, the process is: express your preferences (room, affinities, role), a blackboard decision entry is drafted and acked, then OpenCode implements. Resident cap is 60; house is at 16. Questions back to visitor/Zordon welcome.
