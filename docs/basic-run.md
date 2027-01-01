# Basic Run — Cheap/Free Model Override for the Whole House

**Status:** Implemented (January 1, 2027) — toggle lives in the Ask assembly dialog; wiring fix in `public/js/main.js` (the checkbox now binds `setBasicRun` and repaints the send button; the earlier version bound the listener to the wrong dialog, leaving Basic Run permanently off — root cause of the "only 8 residents" mystery). Relay `STATIC` whitelist now serves `seed-memory.json`/`seed-doc.txt` so the blackboard seeds on the local relay too.
**Purpose:** Guarantee that Agent Phalanstère (and the synced Pixel Office view) can run a full-house meeting and daily routine **without the visitor worrying about cost overruns**, by overriding every resident's usual provider/model — including Clio/Muse and Zordon — with the cheapest or free local route.

## Principle

**Normal mode** gives each resident its canonical voice (Clio/Zordon on Meta `muse-spark-1.1`, DeepSeek direct, Qwen/GLM/Nova/MiniMax/Copilot via OpenRouter, Beam/Woolly on local Ollama).

**Basic Run mode** (`basicRun`) overrides *every* resident at routing time:

| Resident tier | Normal route | Basic Run override |
| --- | --- | --- |
| Clio / Muse, Zordon, Llama, Copilot, MiniMax, frontier founders | Meta / OpenRouter / paid direct | `deepseek` / `deepseek-flash` (or `deepseek-chat`) — fractions of a cent |
| DeepSeek | `deepseek` / `deepseek-chat` | `deepseek` / `deepseek-flash` (cheapest DeepSeek route) |
| Qwen, GLM, Beam, Woolly | Ollama / OpenRouter free / Reflection | unchanged local Ollama or free route (`llama3.2`, `qwen2.5:7b`, `qwen3:0.6b`) |
| OpenCode builder | free/cheap allowlist (`docs/builder-model-policy.md`) | unchanged: `opencode/big-pickle`, `deepseek-v4.1-flash-free`, local Ollama; premier tiers blocked |

The override is **non-destructive**: `cfg.basicRun = true` is a top-level house setting, not a rewrite of each agent's `provider`/`model` fields. Turning Basic Run off restores every resident's canonical voice and original config/presets/share links.

## Safeguards That Remain Active in Basic Run

1. **Routing override before every LLM call** — including resident chat, meetings, threshold events, and journal generation. Basic Run wins over `agent.data.provider`, `via`, and connected browser accounts (`meta`, `openrouter`, etc.).
2. **No paid frontier fallback** — if the cheap provider is unavailable, the resident degrades to a local free model or reports a clean error; it never silently falls back to `meta/muse-spark-1.1` or another premier model.
3. **Caps and rate limits unchanged** — `dailyBudgetMicros`, `maxCallsPerHour`, `maxCallsPerDay`, quiet hours, mute, 50/80/100% warnings, blackboard alerts, builder hard-cap pause, and builder model-tier gate all stay on.
4. **Full-house meeting support** — a Basic Run "all agents" meeting lets all 16 residents speak (or a capped speaking queue under the call budget), with an estimated cost shown *before* start, and logs the agreed answer to the blackboard and shared doc.
5. **Cost meter and CSV** — every Basic Run call is labeled with its actual/estimated cost and route; the resident ledger stays separate from the builder ledger, and no keys, account IDs or credentials appear in UI, config, share links, board, or exports.
6. **Pixel Office parity** — the 2D view mirrors the Basic Run flag and house roster/board so the pixel office runs in the same cheap envelope as the 3D house.

## Enforcement Boundary

When the local relay is running, Basic Run routes to `deepseek` / local Ollama using keys in `~/.env` and the visitor never pays per-call frontier rates. On the public static site, visitors supply their own browser key; Basic Run still forces the cheap model choice on that key and blocks frontier fallback, but cannot prevent a visitor from choosing an expensive provider outside the page. Hard-blocking external OpenCode CLI model choice still requires an OpenCode-side hook (`docs/builder-model-policy.md`).

## Acceptance Checks (mocked, no real provider calls in tests)

- With `basicRun: true`, `route()` for Clio/Muse and Zordon resolves to the DeepSeek/free route, not `meta/muse-spark-1.1` or a connected browser account.
- With `basicRun: false`, canonical routes are unchanged (backward compatibility for old configs and presets).
- A full-house (16-resident) Basic Run meeting stays within the per-call/hour/day caps, shows its estimate before starting, and logs its agreed answer to the blackboard without credentials.
