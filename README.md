# Agent phalanstère

A Three.js house for AI residents, generated from a JSON file. Explore the building, edit its rooms and residents, and talk to the residents when a line is open.

The public site is plain static files in `public/`. There is no build step, no server and no account needed to explore.

**Try it online:** https://photon1c.github.io/agent-phalanstere/

## Quick start

No install or build step is needed. From the repository root:

    # Local version with the relay (serves public/ and can talk to providers)
    python local/phalanstere.py
    # open http://localhost:8808

    # Public site only, plain static files (no relay)
    python -m http.server 8811 --directory public
    # open http://localhost:8811

The local version needs Python 3.9 or later and nothing else; see [Local version](#local-version) for keys. Every push to `main` redeploys `public/` to GitHub Pages with `.github/workflows/pages.yml`.

## Public site (free to explore)

Serve `public/` from any static host, or open the live copy at https://photon1c.github.io/agent-phalanstere/. Do not open `public/index.html` directly from disk: browsers block ES modules on `file://`.

Exploring, rearranging, uploading a house and talking to residents all need no sign-in. Replies need someone to pay for tokens:

- **OpenRouter (visitor pays).** Under Configure → Residents, press **Connect OpenRouter** and sign in. Every visitor uses their own account and credit. After signing in, the page reads `GET /api/v1/key` and shows the credit left, or suggests setting a spending limit on the key when none is set. A **Disconnect** button forgets the key.
- **Keys stay in the browser.** The key is kept in `sessionStorage` for the current tab only, unless the visitor ticks **Remember on this device** (off by default). It is sent only to `openrouter.ai`, never to this site, a share link, a preset or a log. Closing the tab forgets a key that was not remembered.
- **No guessed models.** After connecting, residents are matched against OpenRouter's live model list (`GET /api/v1/models`). The page ranks likely matches and shows the visitor a choice; nothing is used until they confirm it. Each resident may carry an optional `"via"` field (`openrouter`, `opencode` or `direct`) to choose which account answers.
- **Streaming and Stop.** Replies stream into the chat as they are written, with a Stop button. Every refusal has a code and a short message with one way forward (for example: no credit, key rejected, too many messages, message too long, provider down).
- **Cost meter.** The bottom bar shows this visit's spend and number of calls. Before **Ask everyone** or a meeting starts, the button shows how many residents will reply and the estimated cost.
- **Meeting room.** Pick three residents, ask a question, and they post first answers, reply to each other, and return one agreed answer from a chair. That is seven calls, shown in the cost meter as they happen. The residents walk to the meeting-room table while it runs.
- **Share link, tour and picture.** The File tab can copy a share link that carries the whole house compressed after `#h=`; nothing is stored on a server, and every shared house goes through `normalize()` when opened. A 30-second tour plays on a first visit (Skip stops it, Tour replays it). Picture saves a PNG of the current view.
- **Presets.** On the public site, saved presets live in the visitor's browser only.

**Shared houses.** A house opened from a link or file may contain roles written by someone else. Those roles are shown for confirmation before the first message is sent.

**Privacy.** Exploring and building use no tokens. When a resident replies, the conversation goes directly from the browser to OpenRouter and to the model provider OpenRouter chooses. The page keeps the last house, saved presets, the tour flag and confirmed model matches in browser storage. This site does not log message text. It is not affiliated with OpenRouter, OpenCode, Anthropic, OpenAI, xAI, Google, NVIDIA or Ollama.

### OpenCode and direct provider keys (public site)

OpenCode is **not** offered on the public site yet. Two checks are still open (see `docs/public-spec.md`, Phase 2b):

1. Browser access: an `OPTIONS` preflight to OpenCode's inference endpoint from another origin returned `404` without CORS headers on 28 Dec 2026, so a web page cannot call it.
2. Permission: OpenCode's terms do not clearly allow visitors to bring their own keys to a third-party site without written approval.

Until both pass, the page labels OpenCode **local version only** and never handles an OpenCode key. Direct Anthropic, OpenAI, xAI, Google and NVIDIA keys are likewise local-only for now. When OpenCode is used in the local relay, only paid chat models are listed: free models (such as `big-pickle` or ids ending `-free`) are excluded.

## Local version

    python local/phalanstere.py

Open http://localhost:8808. It needs Python 3.9 or later and nothing else. The relay stays local-only: it binds to `127.0.0.1` and only answers requests whose `Host` (and `Origin`, when present) is `localhost` or `127.0.0.1` on that port. Do not expose it to the internet.

`local/phalanstere.py` serves `public/` and relays messages to providers. Put keys in `local/.env` (beside the script) or set them as environment variables, then restart:

    ANTHROPIC_API_KEY=...
    OPENAI_API_KEY=...
    XAI_API_KEY=...
    GEMINI_API_KEY=...
    NVIDIA_API_KEY=...
    OPENROUTER_API_KEY=...
    OPENCODE_API_KEY=...

OpenRouter's route uses `https://openrouter.ai/api/v1`. OpenCode's route uses the Chat Completions endpoint `https://opencode.ai/inference/openai/v1` and lists models from `https://opencode.ai/inference/v1/models` (override with `OPENCODE_BASE_URL` / `OPENCODE_MODELS_URL`). Ollama needs no key. It is found at `http://localhost:11434`, or wherever `OLLAMA_HOST` points. For any other OpenAI-compatible server (LM Studio, vLLM, llama.cpp), set `CUSTOM_BASE_URL`, such as `http://localhost:1234/v1`.

When a line is open, the model field suggests the models that provider offers you. Local presets are saved in the `presets/` folder beside the script. On a remote machine, keep the relay there and tunnel to it: `ssh -L 8808:localhost:8808 you@host`.

## Config file

See `public/example-config.json`. Upload it in the File tab, or drop it on the page. Old config files still load; new fields are optional.

- `seed`: the same seed and settings always give the same house.
- `building`: `floors` 1-6, `centralBays` 3-9 (odd), `wingBays` 0-5, `agentsPerStudio` 1-2. The house grows if the rooms do not fit.
- `rooms`: how many of each, 0-6: `kitchen`, `dining`, `breakroom`, `library`, `meeting`, `workshop`, `servers`, `utility`, `music`, `conservatory`.
- `agents`: `name`, `provider`, `model`, `count` (1-20), `role` (the system prompt), optional `temperature`, optional `via` (`openrouter`, `opencode`, `direct`). At most 60 residents. Providers: `anthropic`, `openai`, `xai`, `google`, `nvidia`, `openrouter`, `opencode`, `ollama`, `custom`.
- `overrides`: hand-made changes to one room, written by the Room type and Refurnish controls.

API keys never belong in a config file, a share link or a preset. `normalize()` ignores key-like fields and reports them.

## Where things are

- `public/index.html`: the page, styles and Content Security Policy
- `public/js/main.js`: scene, panels, chat, tour, meeting room and picture export
- `public/js/lines.js`: the only path to models (relay, accounts, page), routing, live OpenRouter mapping, cost estimates and presets
- `public/js/messages.js`: error codes, their wording and buttons
- `public/js/share.js`: `#h=` share-link encoding and decoding
- `public/js/accounts/`: one file per account (`openrouter.js`, `opencode.js`, shared `common.js`); each exports the same interface
- `public/js/config.js`: providers, presets, validation, room allocation
- `public/js/building.js`, `rooms.js`, `furniture.js`, `kit.js`, `agents.js`, `sky.js`: the house and its residents
- `public/vendor/`: Three.js 0.170.0 and its license
- `local/phalanstere.py`: local-only relay that serves `public/`
- `docs/public-spec.md`: the full specification and phases
- `tests/`: Node and Python tests (mock servers only, no real keys)
- `.github/workflows/pages.yml`: deploys `public/` to GitHub Pages on every push to `main`

## Tests

    node --test
    python -m unittest discover -s tests -p "test_*.py"

The Node tests cover config normalisation, share links, messages, OpenRouter sign-in and streaming against mocked fetch and a local mock HTTP server, OpenCode's paid-model filter, routing, mapping, estimates and spend. The Python tests drive the relay against a local mock provider: static whitelist, Host/Origin checks, OpenRouter/OpenCode routes and the paid-model list. Neither suite uses a real API key or contacts a real provider.

If the inline import map in `public/index.html` changes, recompute its SHA-256 hash and update the `script-src` entry in the Content Security Policy.
