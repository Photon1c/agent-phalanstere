# Agent Phalanstère: public version exploration spec

Dec 28, 2026 · @Leslie Cuadra

## Recommendation

Launch the house as a free static site where visitors connect their own OpenRouter account to talk to residents. The owner then pays nothing for tokens, and the first release needs no accounts, database or server.

- **Host:** Cloudflare Workers. It serves the static files free and can later run the gateway in the same project.
- **Who pays:** the visitor, through OpenRouter first, OpenCode second and direct provider keys third. An owner-funded free allowance is a later, optional phase with a hard daily cap.
- **Local use:** `phalanstere.py` stays as it is, for people running the house on their own machine with their own keys or Ollama.
- **Order:** static site, then OpenRouter, then more accounts, then the free allowance, then shared features. The repository is public under the MIT license.

## What exists and what blocks a public launch

The house itself is ready to host as static files. The model relay is not: it was built for one trusted person on localhost.

| Part | Files | Public-ready? |
| --- | --- | --- |
| 3D house, config upload, room editing | `index.html`, `js/`, `vendor/` | Yes, as static files |
| Presets | `js/lines.js` | Yes, in the visitor’s browser only |
| Model calls | `js/lines.js` calling `api/chat` | No, needs a new gateway |
| Python relay | `phalanstere.py` | No, keep it for local use |

Five things in the current code stop a direct deployment:

1. The relay has no accounts, so anyone who reaches it spends the owner’s API keys.
2. It binds to `127.0.0.1` and accepts only `localhost` in the Host header. That is a deliberate guard. Do not loosen it to go public.
3. It waits for the whole answer before replying. Hosts that cut off silent requests will fail on slow models.
4. Each reply may run to 8,192 output tokens and the full conversation is resent every time. There is no usage record.
5. Presets are written to one shared folder, so visitors would overwrite each other.

## Who can do what

Everyone can explore, build and furnish without signing in. Only messages to a model need someone to pay.

| Mode | Can do | Who pays for tokens | Phase |
| --- | --- | --- | --- |
| Visitor | Explore, upload a config, edit rooms, save presets in the browser | No tokens used | 1 |
| Connected | All of the above, plus message any resident their account can reach | The visitor’s OpenRouter credit | 2 |
| Signed in | All of the above, plus a small daily allowance on one low-cost model | The owner, under a daily cap | 3 |
| Local | Everything, including Ollama, through `phalanstere.py` | The person’s own keys | Works today |

[OpenRouter’s sign-in](https://openrouter.ai/docs/guides/overview/auth/oauth.md) returns an API key that belongs to the visitor. Its examples run entirely in the browser, and it accepts localhost callbacks on any port, so the flow can be tested locally.

### Accounts people can connect

OpenRouter is the default, OpenCode is second and direct provider keys are third. Only OpenRouter is ready for the public site today. The other two start in the local relay.

| Order | Account | Local relay | Public site |
| --- | --- | --- | --- |
| 1 | OpenRouter | Phase 2 | Phase 2, by sign-in |
| 2 | [OpenCode](https://opencode.ai/docs/zen/) | Phase 2, with the person’s API key | Phase 2b, after two checks |
| 3 | Anthropic, OpenAI, xAI, Google, NVIDIA | Works today | Phase 2b, only where the provider allows browser calls |

OpenCode must pass both checks before it appears on the public site:

1. **Browser access.** OpenCode’s API [refused calls from web pages](https://github.com/anomalyco/opencode/issues/31041) when this was reported in June 2026. The issue is closed, but the page does not say whether a fix shipped.
2. **Permission.** [OpenCode’s terms](https://opencode.ai/legal/terms-of-service) limit use to a person’s own internal use, and bar giving an API key to a third party without written approval. Ask OpenCode whether visitors may use their own key on this site.

If browser access is still blocked, do not route visitors’ OpenCode keys through the gateway. That would hand their keys to the site. OpenCode’s free chat models also work only inside OpenCode, so list paid models only.

## Token cost management

Every message passes five checks in this order: local relay, connected account, sign-in, personal allowance, house budget. The first two never cost the owner anything.

```
on Send:
  local relay running?            yes -> the local relay answers
  own account connected?          yes -> that account answers, the visitor pays
  signed in?                      no  -> not_connected (phase 2) or login_required (phase 3)
  personal allowance left today?  no  -> allowance_used
  house budget left today?        no  -> house_closed
  otherwise                           -> house model answers, the owner pays
```

### What a message costs

Model choice matters more than message count: the same message costs 40 times more on Claude Opus 5.6 than on Claude Haiku 5.5. The example assumes 1,500 input and 400 output tokens.

| Case | Haiku 5.5 | Opus 5.6 |
| --- | --- | --- |
| Price per million tokens, input / output | $0.10 / $0.50 | $4 / $20 |
| One message | $0.00035 | $0.014 |
| Messages for $5 | about 14,285 | about 357 |

Prices are from [Anthropic’s pricing page](https://platform.claude.com/docs/en/about-claude/pricing). Haiku’s rates rise fivefold on prompts over 100,000 tokens.

Today’s limits are unsafe for a shared budget. With 60 Opus residents, one **Ask everyone** to every resident could reach $9.83 in output alone, at 8,192 tokens each.

### Starting limits for the free allowance

These are proposals to tune after a week of real use.

| Limit | Start with |
| --- | --- |
| Models | One low-cost house model, chosen by the server |
| Per person | 20 messages a day |
| Whole house | $5 a day, so at most $155 in a 31-day month |
| Input | 4,000 tokens, oldest turns dropped first |
| Output | 400 tokens |
| Ask everyone | Connected accounts only |

At those caps the longest allowed message costs $0.0006, so $5 covers at least 8,333 messages.

### Counting rules

1. Before calling the model, reserve the highest possible cost in one atomic step. Refuse if either limit would be passed.
2. After the reply, replace the reservation with the cost from the provider’s usage numbers.
3. If the visitor disconnects or usage is missing, keep the full reservation. Release it only if the provider rejected the request before generating.
4. Store money as whole millionths of a dollar, never as floating point.
5. Reset at midnight UTC and show the reset in the visitor’s own time.
6. Set a spending limit in the provider’s console as well, in case this code is wrong.

### What people see

Each refusal says what happened and offers one way forward. The server sends the code, and the page owns the wording.

| Code | HTTP | Message | Button |
| --- | --- | --- | --- |
| `not_connected` | none | Residents need a connected account to reply. Exploring the house is free. | Connect OpenRouter |
| `login_required` | 401 | Sign in for 20 free messages a day, or connect your own account. | Sign in |
| `allowance_used` | 429 | You have used today’s free messages. More arrive at {time}. | Connect OpenRouter |
| `house_closed` | 503 | The house has given out all its free replies today. It reopens at {time}. | Connect OpenRouter |
| `model_not_included` | 403 | {model} is not part of the free allowance. Connect an account to use it. | Connect OpenRouter |
| `no_credit` | 402 | Your {account} credit or spending limit is used up. | Open account |
| `key_rejected` | 401 | {account} no longer accepts this connection. Connect again. | Reconnect |
| `slow_down` | 429 | Too many messages at once. Try again in {seconds} seconds. | Try again |
| `too_long` | 413 | That message is too long for the free allowance. | Edit message |
| `provider_down` | 502 | {provider} is not answering right now. | Try again |

Before **Ask everyone** runs, the button should state how many models will reply and the estimated cost.

## Deployment options

Cloudflare Workers fits best because slow model replies do not hit a time limit and the first two phases can run free. Any of these can host phase 1, since the house is about 233 KB of compressed static files.

| Host | Long model replies | Cost to start | Fit |
| --- | --- | --- | --- |
| [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/limits/index.md) | No duration limit while the visitor stays connected. Waiting on the model does not count as CPU time. | [Static files free](https://developers.cloudflare.com/workers/platform/pricing/), 100,000 gateway requests a day free, then $5 a month | **Recommended** |
| [Netlify](https://docs.netlify.com/functions/api/) | Streaming functions stop at 60 seconds | [300 free credits a month](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) | Good for phases 1 and 2 |
| Your own VPS | You set the limits | What you already pay | Good if the gateway should stay in Python |
| [Heroku](https://devcenter.heroku.com/articles/request-timeout) | First byte within 30 seconds, then no gap over 55 seconds | [$5 a month, sleeps after 30 minutes; $7 always on](https://www.heroku.com/pricing/) | Not recommended |

- **Netlify:** each production deploy costs 15 credits, so 20 deploys use up a free month. That matters if Opencode pushes to the live branch often. Use deploy previews, which are not metered.
- **Heroku:** it works and [still takes card customers](https://www.heroku.com/blog/an-update-on-heroku/), but it moved to a maintenance-focused model in February 2026. It is a weak base for a new project.
- **VPS:** you own TLS, updates and abuse protection. Put a reverse proxy in front and write a separate gateway instead of exposing `phalanstere.py`.
- **Cloudflare’s trade-off:** the gateway would be TypeScript, not Python. It is small, and phase 2 does not need it at all.

## Feature ideas

Start with share links and the meeting room. Share links spread the project at no token cost, and the meeting room gives the building a purpose that a chat window lacks. Sizes are rough guesses: S is about a day, M a few days, L a week or more.

| ID | Feature | What it adds | Tokens | Size | Phase |
| --- | --- | --- | --- | --- | --- |
| F1 | Share link | The whole house packed into a link, with no server storage | None | S | 1 |
| F2 | Guided tour | A 30-second camera flight for first visits | None | S | 1 |
| F3 | Picture export | A PNG of the current view for sharing | None | S | 1 |
| F4 | Streaming replies | Words appear as they are written | Same | M | 2 |
| F5 | Cost meter | Spend for this visit, and an estimate before group sends | None | S | 2 |
| F6 | Meeting room | Three residents debate a question and return one answer | About 7 calls | M | 2 |
| F7 | Local Ollama from the public site | Private, free replies for people who run Ollama | None | M | 2 |
| F8 | Public gallery | Browse and copy other people’s houses | None | L | 4 |
| F9 | Workshop tasks | Residents use tools such as running code or reading files | High | L | 4 |
| F10 | House memory | The library keeps notes that residents can read | Raises input | L | 4 |
| F11 | Visiting together | Several people in one house at once | None | L | 4 |
| F12 | Furniture packs | People add rooms and furniture through a documented format | None | M | 4 |

**F6, meeting room:** three first answers, three replies to each other, then one summary makes seven calls. Residents walk to the table while it runs, and each call shows in the cost meter.

**F7, local Ollama:** Chrome asks the visitor’s permission before a public site can reach `localhost`, under a permission named [`loopback-network`](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access.md). Ollama must also allow the site’s address through `OLLAMA_ORIGINS`. Ask only when someone presses a button, never on page load. Test Firefox and Safari before promising support.

**F9, workshop tasks:** start with the local relay driving the person’s own OpenCode server, so a resident at the workbench is a real coding agent. Keep this local-only. A public web page should never be able to direct an agent that can edit files on someone’s computer.

## Security and abuse

The two risks that cost real money are a stolen visitor key and a drained house budget.

- **Visitor keys:** keep every account key in `sessionStorage` by default, with an opt-in to remember it. Send each key only to the service that issued it, such as `openrouter.ai`. Never put it in a link, a preset, a log or an error report.
- **Script injection:** add a content security policy that allows scripts only from the site itself. Move the inline import map to a hash or nonce. Keep names, roles and model replies as plain text.
- **Shared houses:** a role in someone else’s config is a prompt a stranger wrote. Show imported roles before the first message is sent, and run every shared config through `normalize()`.
- **House budget:** the server picks the model, token limits and price. Ignore any the browser sends. Add rate limits per account and per IP address, and a bot check at sign-in.
- **Privacy:** log token counts, cost, model and error code. Do not log message text. State this on the page, along with the fact that messages go to OpenRouter and the model provider.
- **Names:** say the project is not affiliated with the model providers. Keep the original robot bodies and use no provider logos.
- **Terms:** before phase 3, check that each provider’s terms allow public users on the owner’s key.

Do not fund the free allowance from an OpenCode account. Its terms do not allow use on behalf of third parties without written approval.

## Opencode handoff

Work one phase at a time, and stop for review when its checks pass. Phases 1 and 2 are ready to build. Phase 2b waits for two checks on OpenCode, and phases 3 and 4 wait for the open decisions.

### Rules for the agent

- `js/lines.js` is the only way the page reaches models. From phase 2 it calls the account files. Keep `route(provider)` and `ask(agent, history, onText, signal)` as the interface, so `main.js` does not need to know who pays.
- Leave `phalanstere.py` local-only. Do not change its Host, Origin or bind checks.
- Keep plain ES modules with no build step. Three.js stays at version 0.170.0 in `vendor/`.
- Old config files and browser presets must still load. Any new field is optional.
- Never guess an OpenRouter model name. Read the list from its models endpoint and let the visitor confirm the match.
- Do not use a real API key in tests. Use a mock server.

### Target layout

```
LICENSE                       MIT
README.md
docs/public-spec.md
public/                       index.html, js/, vendor/ (moved from the project root)
public/js/lines.js            picks a route, returns replies
public/js/messages.js         error codes and their wording (phase 2)
public/js/accounts/           one file per account type
  openrouter.js               phase 2
  opencode.js                 phase 2b
  direct.js                   phase 2b
gateway/                      Cloudflare Worker, TypeScript (phase 3)
local/phalanstere.py          serves ../public
tests/                        config, routing, budget, browser smoke test
```

Each account file exports the same functions, so adding one never touches `main.js`:

```
id, label
status()                      -> { connected, creditLeft? }
connect()                     sign-in or key entry
disconnect()                  forgets the key
models()                      -> [{ id, name }]
send({ model, system, messages, signal, onText })
                              -> { text, inputTokens, outputTokens }
                              throws { code } from messages.js
```

A resident may carry an optional `via` field: `openrouter`, `opencode` or `direct`. Without it, use the first connected account in that order that offers the resident’s model.

### Phase 1: public static house

- [x] Add an MIT `LICENSE`, and keep the Three.js license file in `vendor/`
- [x] Search the files and Git history for API keys, `.env` files and saved presets before the repository goes public. Add `.env` and `presets/` to `.gitignore`. (No Git repository exists yet, so only files on disk were scanned; scan the first commit history before pushing.)
- [x] Move files into the layout above and update the static path in `phalanstere.py`
- [ ] Deploy `public/` with preview builds for each branch (main is live at https://photon1c.github.io/agent-phalanstere/ via GitHub Pages and `.github/workflows/pages.yml`; per-branch previews are not set up yet)
- [x] Replace the “Run phalanstere.py” wording with a message that suits public visitors, plus a link to the repository
- [x] Add F1 share links: compressed config after `#h=`, passed through `normalize()` on load
- [x] Add F2 guided tour and F3 picture export
- [x] Add the content security policy and a short privacy note

**Done when:** a new visitor can explore on a phone and a desktop with no console errors, a share link opens the same house in another browser, and the local relay still works.

### Phase 2: connected accounts

- [x] Build the account interface above, with `openrouter.js` as its first user
- [x] Add OpenRouter sign-in with PKCE (`S256`) and check `state` on return
- [x] Clear the code from the address bar, and add a Disconnect button that forgets the key
- [x] After connecting, read `GET /api/v1/key`. Show `limit_remaining`, or suggest setting a spending limit when `limit` is null.
- [x] Map each resident’s provider and model to an OpenRouter model, chosen from the live list
- [x] Stream replies through the existing `onText` callback, with a Stop button
- [x] Add every code in the message table to `messages.js`. On OpenRouter’s 402, read `error.metadata.limit_source`: `openrouter_in_flight_budget` means `slow_down`, and the others mean `no_credit`.
- [x] Add F5 cost meter, then F6 meeting room
- [x] In `phalanstere.py`, add `openrouter` (`OPENROUTER_API_KEY`) and `opencode` (`OPENCODE_API_KEY`) as routes. Take the OpenCode endpoints from its current documentation.

**Done when:** each error code can be triggered against a mock server and shows its message and button, no key appears outside `sessionStorage` and calls to OpenRouter, and closing the tab forgets the connection.

### Phase 2b: OpenCode and direct keys

- [x] Test OpenCode’s browser access with the command below. It passes if the response allows the site’s origin and the `authorization` header. (Tested 28 Dec 2026: `OPTIONS` returned HTTP 404 with no CORS headers, so this check failed.)
- [ ] Get written confirmation from OpenCode that visitors may use their own key on the site
- [x] If both pass, add `opencode.js` with key entry and paid models only. If either fails, show OpenCode as available in the local version. (Browser access failed, so the public page shows OpenCode as local-only; `accounts/opencode.js` is gated until both checks pass, and the local relay lists only paid OpenCode models.)
- [ ] Run the same browser test for Anthropic, OpenAI, xAI, Google and NVIDIA. Add `direct.js` for those that pass, and label the rest local-only.

```
curl -i -X OPTIONS https://opencode.ai/inference/openai/v1/chat/completions \
  -H "Origin: https://YOUR-SITE" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: authorization,content-type"
```

**Done when:** each account passes the same mock-server tests as OpenRouter, and network logs show every key going only to the service that issued it.

### Phase 3: free allowance

- [ ] Build the gateway with `POST /v1/chat` and `GET /v1/me`
- [ ] Add sign-in and a bot check
- [ ] Keep both budgets in one Durable Object, so a reservation is atomic
- [ ] Add an owner switch that turns free replies off at once

```
POST /v1/chat   { residentName, role, messages[] }
  200  event stream: delta {text} ... done {inputTokens, outputTokens, messagesLeft}
  4xx/5xx  { error: { code, resetAt?, retryAfter? } }

GET /v1/me      { signedIn, messagesLeft, resetAt, houseOpen, model }
```

If a stream fails after it starts, send `error {code}` as the last event.

**Done when:** 100 simultaneous requests against a budget for 10 let exactly 10 through, a dropped connection keeps its reservation, and a model name sent by the browser has no effect.

### Phase 4: shared features

Write a separate spec for F8 to F12 once people are using the house. Each one needs accounts, storage or moderation.

### First prompt for Opencode

```
Read docs/public-spec.md, README.md and js/lines.js. Build Phase 1 only.
Follow "Rules for the agent". Before editing, list the files you will move or
change. When the "Done when" checks pass, report how you tested each one and stop.
```

## Open decisions

Two decisions are settled: the repository is public under the MIT license, and accounts connect in the order OpenRouter, OpenCode, then direct provider keys. These remain:

| Decision | Suggested answer | Needed by |
| --- | --- | --- |
| Whose name goes on the MIT license? | The person or business that will own the project | Phase 1 |
| Will OpenCode approve visitors using their own keys here? | Ask during phase 2 | Phase 2b |
| Will you fund free replies at all? | Decide after phase 2, from how many visitors connect | Phase 3 |
| What is the daily budget? | $5 | Phase 3 |
| Which sign-in? | GitHub, since early visitors are likely developers | Phase 3 |
| Who moderates a public gallery? | No gallery until someone can | Phase 4 |

Visitors can cap their own spending: OpenRouter lets people [set a limit on each key](https://openrouter.ai/docs/api_reference/limits.md), and the site can read what is left.
