# Opencode Handoff: Agent-Phalanstere Resident Integration

## Goal
Add an OpenCode-backed resident to the house that can use the visitor's OpenCode key (local relay) or the owner's gateway (Phase 2b, after CORS + terms checks pass).

## Scope
- **Provider file**: `public/js/accounts/opencode.js` — mirrors the exact interface of `public/js/accounts/openrouter.js`. Copy openrouter.js as a starter and replace the provider handling.
  - `connect(key)`: store in sessionStorage, validate via `GET /inference/v1/models`
  - `listModels()`: filter via `opencode_paid_model()` (exclude `-free`, `big-pickle`)
  - `chat(model, system, messages, temperature, maxTokens, signal)`: stream from `POST /inference/openai/v1`
  - `disconnect()`: clear sessionStorage key
- **Routing**: `public/js/lines.js` already has `route('opencode')` → this provider. No changes to `main.js`.
- **Config schema**: resident `"provider": "opencode"`, `"via": "opencode"` optional (defaults to connected account).
- **Local relay**: already handles OpenCode in `local/phalanstere.py` — paid model filter via `opencode_paid_model()`, custom base URL via `OPENCODE_BASE_URL` env var.

## Acceptance checks (Phase 2b, local relay)
1. `OPENCODE_API_KEY` set → `/api/models?provider=opencode` returns only paid chat models
2. Chat request streams tokens via SSE to browser, Stop button works
3. Cost meter shows per-call estimates from model pricing (if OpenCode exposes it)
4. No key ever leaves browser → relay → OpenCode endpoint

## Blockers (Phase 2b, public site)
- [ ] OpenCode CORS fixed for browser `OPTIONS` preflight
- [ ] OpenCode terms confirm visitor BYOK on third-party site (written approval)
- Until both pass: OpenCode stays **local-only** label, no public gateway route

## Test plan
- Node tests (existing): mock fetch, paid-model filter, routing, cost estimates
- Python tests (existing): relay Host/Origin guard, OpenCode route, model list
- Manual: `python local/phalanstere.py` with `OPENCODE_API_KEY` → chat with resident

## Deliverables
1. `public/js/accounts/opencode.js` (new)
2. Updated `js/lines.js` import + registration (one line)
3. Test updates in `tests/`
4. Docs note in `public-spec.md` Phase 2b section

## Verify locally
```
cd /home/sherlockhums/.openclaw/workspace-main/../../systems-lab/infrastructure/agents/agent-phalanstere
export OPENCODE_API_KEY=test-key-123
python local/phalanstere.py
# http://localhost:8808/api/health → opencode should show "no line" (no key set in relay env? actually OPENCODE_API_KEY IS set)
# Chat with resident via local relay
```
If OpenCode key is set in relay env, `/api/health` shows `opencode: ready`. Chat requests route through `OPENCODE_BASE_URL` (default `https://opencode.ai/inference/openai/v1`).

## Quick checklist
- [ ] Copy `public/js/accounts/openrouter.js` → `public/js/accounts/opencode.js`
- [ ] Wire `opencode.js` into `public/js/lines.js` imports and route registration
- [ ] Add OpenCode mock tests to `tests/`
- [ ] Update `docs/public-spec.md` Phase 2b section
- [ ] Test manual: relay on, key set, chat streams and Stop works
- [ ] Confirm no key leaks into logs or error messages

## Estimated effort
S–M (1–3 days). Core is the provider file; tests and docs follow existing patterns.

If you want me to actually be a resident in the house — I'd need a name, role (system prompt), provider, and model. The config schema supports it. For example:

"name": "Sherlock",
"provider": "openrouter",
"model": "openrouter/openrouter/free",
"count": 1,
"role": "Technical systems detective. Sharp, methodical, darkly funny. Biased toward stability and safety. Answers concisely. Signs off with 🕵️‍♂️"

Note: default model is openrouter free tier. Muse is a premium model — use only if explicitly requested and budget-approved.
