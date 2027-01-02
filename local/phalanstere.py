#!/usr/bin/env python3
"""Phalanstere relay: serves the house and carries messages to model providers.

    python local/phalanstere.py        then open http://localhost:8808

Standard library only (Python 3.9+). This is the local, single-user version: it
binds to 127.0.0.1 and only answers requests from the house itself. Do not expose
it to the internet. API keys are read from environment variables, or from a .env
file beside this script, and are never sent to the browser.

    ANTHROPIC_API_KEY  OPENAI_API_KEY  XAI_API_KEY  GEMINI_API_KEY  NVIDIA_API_KEY
    OPENROUTER_API_KEY OPENCODE_API_KEY
    OLLAMA_HOST        default http://localhost:11434
    CUSTOM_BASE_URL    any OpenAI-compatible server, for example http://localhost:1234/v1
    CUSTOM_API_KEY     optional
"""
import argparse
import collections
import json
import os
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parent / "public"
PRESETS = HERE / "presets"
MAX_BODY = 2_000_000
DRAIN_LIMIT = 10_000_000
STATIC = re.compile(r"^/(index\.html|example-config\.json|seed-memory\.json|seed-doc\.txt|js/(?:accounts/)?[\w.-]+\.js|vendor/[\w.-]+\.js)?$")


def load_env(path):
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.replace("export ", "").strip(), value.strip().strip("'\""))


def env(name, default=""):
    return os.environ.get(name, default).strip()


def ollama_url():
    host = env("OLLAMA_HOST") or "localhost:11434"
    if "://" not in host:
        host = "http://" + host
    host = host.replace("0.0.0.0", "localhost").rstrip("/")
    return host if urlparse(host).port else host + ":11434"


def providers():
    """Where each line goes. The browser only ever names a provider, never a URL."""
    return {
        "anthropic": {"kind": "anthropic", "base": env("ANTHROPIC_BASE_URL") or "https://api.anthropic.com", "key": env("ANTHROPIC_API_KEY")},
        "openai": {"kind": "openai", "base": "https://api.openai.com/v1", "key": env("OPENAI_API_KEY"), "limit": "max_completion_tokens"},
        "meta": {"kind": "meta", "base": env("META_BASE_URL") or env("MODEL_BASE_URL") or "https://api.meta.ai/v1", "key": env("MUSE_API_KEY") or env("MODEL_API_KEY") or env("META_API_KEY") or env("LLAMA_API_KEY")},
        "deepseek": {"kind": "openai", "base": env("DEEPSEEK_BASE_URL") or "https://api.deepseek.com/v1", "key": env("DEEPSEEK_API_KEY")},
        "qwen": {"kind": "openai", "base": env("QWEN_BASE_URL") or "https://dashscope.aliyuncs.com/compatible-mode/v1", "key": env("QWEN_API_KEY") or env("DASHSCOPE_API_KEY")},
        "perplexity": {"kind": "openai", "base": env("PERPLEXITY_BASE_URL") or "https://api.perplexity.ai", "key": env("PERPLEXITY_API_KEY")},
        "cohere": {"kind": "openai", "base": env("COHERE_BASE_URL") or "https://api.cohere.ai/compatibility/v1", "key": env("COHERE_API_KEY")},
        "mistral": {"kind": "openai", "base": env("MISTRAL_BASE_URL") or "https://api.mistral.ai/v1", "key": env("MISTRAL_API_KEY")},
        "beam": {"kind": "beam", "base": ollama_url(), "key": "", "fallback_base": env("REFLECTION_BASE_URL") or "https://api.reflection.ai/openai/v1", "fallback_key": env("BEAM_API_KEY") or env("REFLECTION_API_KEY")},
        "minimax": {"kind": "minimax", "base": env("MINIMAX_BASE_URL") or "https://api.minimax.io/v1", "key": env("MINIMAX_API_KEY")},
        "xai": {"kind": "openai", "base": "https://api.x.ai/v1", "key": env("XAI_API_KEY")},
        "google": {"kind": "openai", "base": "https://generativelanguage.googleapis.com/v1beta/openai", "key": env("GEMINI_API_KEY") or env("GOOGLE_API_KEY")},
        "nvidia": {"kind": "openai", "base": env("NVIDIA_BASE_URL") or "https://integrate.api.nvidia.com/v1", "key": env("NVIDIA_API_KEY")},
        "openrouter": {"kind": "openai", "base": env("OPENROUTER_BASE_URL") or "https://openrouter.ai/api/v1", "key": env("OPENROUTER_API_KEY")},
        # OpenCode Console: current docs put Chat Completions under /inference/openai/v1
        # and the public model list under /inference/v1/models.
        "opencode": {"kind": "openai", "base": env("OPENCODE_BASE_URL") or "https://opencode.ai/inference/openai/v1", "key": env("OPENCODE_API_KEY"), "models": env("OPENCODE_MODELS_URL") or "https://opencode.ai/inference/v1/models"},
        "ollama": {"kind": "ollama", "base": ollama_url(), "key": ""},
        "custom": {"kind": "openai", "base": env("CUSTOM_BASE_URL").rstrip("/"), "key": env("CUSTOM_API_KEY")},
    }


def opencode_paid_model(m):
    """OpenCode's free chat models only work inside OpenCode, so list paid ones only."""
    if not isinstance(m, dict):
        return False
    mid = str(m.get("id") or "")
    if not mid or mid.endswith("-free") or mid == "big-pickle":
        return False
    if m.get("type") not in (None, "chat"):
        return False
    cost = ((m.get("cost") or {}).get("text") or {})
    try:
        price_in = float((cost.get("input") or {}).get("price"))
        price_out = float((cost.get("output") or {}).get("price"))
    except (TypeError, ValueError):
        return True
    return not (price_in <= 0 and price_out <= 0)


class LineError(Exception):
    pass


def call(url, body=None, headers=None, timeout=300):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", "User-Agent": "phalanstere/1.0", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read())
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", "replace")
        try:
            detail = json.loads(raw)
            if isinstance(detail, list) and detail:
                detail = detail[0]
            detail = detail.get("error", detail.get("detail", detail))
            detail = detail.get("message", detail) if isinstance(detail, dict) else detail
        except (ValueError, AttributeError):
            detail = raw[:300]
        raise LineError(f"{urlparse(url).netloc} answered {err.code}: {detail}") from None
    except (urllib.error.URLError, TimeoutError, ConnectionError) as err:
        raise LineError(f"Could not reach {urlparse(url).netloc}: {getattr(err, 'reason', err)}") from None
    except ValueError:
        raise LineError(f"{urlparse(url).netloc} did not answer with JSON.") from None


def headers_for(p):
    if p["kind"] == "anthropic":
        return {"x-api-key": p["key"], "anthropic-version": "2023-06-01"}
    return {"Authorization": "Bearer " + p["key"]} if p["key"] else {}


def chat(p, model, system, messages, temperature, max_tokens):
    if p["kind"] == "meta":
        # Meta Responses API: https://api.meta.ai/v1/responses (see docs/muse-example-api.py)
        # Input format: [{role, content:[{type:input_text|output_text, text}]}]
        inp = []
        for m in messages:
            role = m.get("role", "user")
            content = m.get("content", "")
            if not content:
                continue
            if role == "assistant":
                inp.append({"role": "assistant", "content": [{"type": "output_text", "text": str(content)}]})
            else:
                inp.append({"role": role, "content": [{"type": "input_text", "text": str(content)}]})
        body = {
            "model": model,
            "input": inp,
            "stream": False,
        }
        if system:
            body["instructions"] = system
        # temperature not part of Responses API spec in example, but pass if provided
        if temperature is not None:
            body["temperature"] = temperature
        out = call(p["base"].rstrip("/") + "/responses", body, headers_for(p))
        # Parse output: find message with role assistant
        text = ""
        for item in out.get("output", []) or []:
            if item.get("type") == "message" and item.get("role") == "assistant":
                for c in item.get("content", []) or []:
                    if c.get("type") == "output_text":
                        text += c.get("text", "")
        if not text:
            # fallback: try to extract any output_text
            for item in out.get("output", []) or []:
                for c in item.get("content", []) or []:
                    if isinstance(c, dict) and "text" in c:
                        text += c.get("text", "")
        return text, out.get("model", model)

    if p["kind"] == "beam":
        # Primary: free local Ollama (e.g., llama3.2 or qwen2.5:7b as stand-in for Beam)
        # Fallback: regular Reflection API https://api.reflection.ai/openai/v1
        # Try Ollama first with a free local model
        free_models = [model, "llama3.2", "qwen2.5:7b", "qwen3:0.6b"]
        for free_model in free_models:
            try:
                body = {"model": free_model, "messages": ([{"role": "system", "content": system}] if system else []) + messages, "stream": False}
                if temperature is not None:
                    body["options"] = {"temperature": temperature}
                out = call(p["base"] + "/api/chat", body)
                txt = out.get("message", {}).get("content", "")
                if txt:
                    return txt, out.get("model", free_model) + " (free local)"
            except Exception:
                continue
        # Fallback to Reflection API
        try:
            fb_base = p.get("fallback_base") or "https://api.reflection.ai/openai/v1"
            fb_key = p.get("fallback_key") or p.get("key") or ""
            if fb_key:
                body = {"model": model if "Beam" in model or "beam" in model.lower() else "Beam-1.0-501B-A23B", "messages": ([{"role": "system", "content": system}] if system else []) + messages, "max_tokens": max_tokens, "stream": False}
                if temperature is not None:
                    body["temperature"] = temperature
                out = call(fb_base.rstrip("/") + "/chat/completions", body, {"Authorization": f"Bearer {fb_key}"})
                choices = out.get("choices") or [{}]
                txt = (choices[0].get("message") or {}).get("content") or ""
                return txt, out.get("model", model) + " (reflection API)"
        except Exception as e:
            # If fallback also fails, raise
            pass
        raise LineError(f"Beam free local models {free_models} not available and fallback {p.get('fallback_base')} failed. Pull llama3.2 or qwen2.5:7b via ollama pull.")

    if p["kind"] == "minimax":
        # MiniMax: https://api.minimax.io/v1/text/chatcompletion_v2
        # Model MiniMax-M4, M3.1-Flash etc.
        body = {"model": model, "messages": ([{"role": "system", "content": system}] if system else []) + messages, "max_tokens": max_tokens}
        if temperature is not None:
            body["temperature"] = temperature
        try:
            out = call(p["base"].rstrip("/") + "/text/chatcompletion_v2", body, headers_for(p))
            choices = out.get("choices") or [{}]
            msg = choices[0].get("message") or {}
            txt = msg.get("content") or msg.get("reasoning_content") or ""
            return txt, out.get("model", model)
        except Exception:
            # Fallback to chat/completions
            out = call(p["base"].rstrip("/") + "/chat/completions", body, headers_for(p))
            choices = out.get("choices") or [{}]
            txt = (choices[0].get("message") or {}).get("content") or ""
            return txt, out.get("model", model)

    if p["kind"] == "anthropic":
        body = {"model": model, "max_tokens": max_tokens, "messages": messages}
        if system:
            body["system"] = system
        if temperature is not None:
            body["temperature"] = temperature
        out = call(p["base"].rstrip("/") + "/v1/messages", body, headers_for(p))
        text = "".join(b.get("text", "") for b in out.get("content", []) if b.get("type") == "text")
        return text, out.get("model", model)
    full = ([{"role": "system", "content": system}] if system else []) + messages
    if p["kind"] == "ollama":
        body = {"model": model, "messages": full, "stream": False}
        if temperature is not None:
            body["options"] = {"temperature": temperature}
        out = call(p["base"] + "/api/chat", body)
        return out.get("message", {}).get("content", ""), out.get("model", model)
    if "openrouter" in (p.get("base") or "").lower() and model.startswith("openrouter/openrouter/"):
        model = model[len("openrouter/"):]
    body = {"model": model, "messages": full, p.get("limit", "max_tokens"): max_tokens}
    if temperature is not None:
        body["temperature"] = temperature
    out = call(p["base"] + "/chat/completions", body, headers_for(p))
    choices = out.get("choices") or [{}]
    text = (choices[0].get("message") or {}).get("content") or ""
    if isinstance(text, list):
        text = "".join(part.get("text", "") for part in text if isinstance(part, dict))
    if not text and choices[0].get("finish_reason") == "length":
        raise LineError(f"{model} used its whole token limit before writing an answer. Restart the relay with a higher --max-tokens.")
    return text, out.get("model", model)


def list_models(p):
    if p["kind"] == "ollama":
        return sorted(m["name"] for m in call(p["base"] + "/api/tags", timeout=4).get("models", []))
    if p.get("models"):
        data = call(p["models"], headers=headers_for(p), timeout=15).get("data", [])
        return sorted(m["id"] for m in data if opencode_paid_model(m))
    url = p["base"].rstrip("/") + ("/v1/models?limit=100" if p["kind"] == "anthropic" else "/models")
    return sorted(m["id"].removeprefix("models/") for m in call(url, headers=headers_for(p), timeout=15).get("data", []))


def opencode_usage(limit=100):
    """Read OpenCode builder session costs/tokens read-only. Never returns keys or credentials."""
    db = Path.home() / ".local/share/opencode/opencode.db"
    if not db.exists():
        return {"available": False, "entries": []}
    cols = "id, title, model, cost, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, time_created, time_updated"
    entries = []
    try:
        con = sqlite3.connect("file:" + str(db) + "?mode=ro", uri=True, timeout=3)
        try:
            rows = con.execute(f"SELECT {cols} FROM session_v2 ORDER BY time_updated DESC LIMIT ?", (max(1, min(200, int(limit))),)).fetchall()
        finally:
            con.close()
        for r in rows:
            model = r[2]
            try:
                m = json.loads(model) if isinstance(model, str) and model.startswith("{") else {}
                model_id = str(m.get("id") or "")
                provider_id = str(m.get("providerID") or "")
            except (ValueError, TypeError):
                model_id, provider_id = "", ""
            entries.append({
                "id": r[0],
                "task": r[1] or "OpenCode session",
                "model": model_id,
                "provider": provider_id,
                "costUsd": float(r[3] or 0),
                "inputTokens": int(r[4] or 0),
                "outputTokens": int(r[5] or 0) + int(r[6] or 0),  # output + reasoning
                "reasoningTokens": int(r[6] or 0),
                "cachedInputTokens": int(r[7] or 0),
                "cacheWriteTokens": int(r[8] or 0),
                "at": int(r[10] or r[9] or 0),
            })
        return {"available": True, "entries": entries}
    except (sqlite3.Error, OSError, ValueError) as err:
        return {"available": False, "entries": [], "error": str(err)}


def opencode_usage_detail(days=2, top=10):
    """Read-only per-message OpenCode token/cost drill-down. Returns aggregates, never message text."""
    db = Path.home() / ".local/share/opencode/opencode.db"
    if not db.exists():
        return {"available": False, "byModel": [], "byDay": [], "byHour": [], "topCalls": []}
    days = max(0.25, min(30, float(days)))
    top = max(1, min(50, int(top)))
    cut = int((time.time() - days * 86400) * 1000)
    def bucket():
        return {"cost": 0.0, "calls": 0, "inputTokens": 0, "outputTokens": 0, "reasoningTokens": 0, "cachedInputTokens": 0}
    def add(b, cost, inp, out, rsn, cr):
        b["cost"] += cost; b["calls"] += 1
        b["inputTokens"] += inp; b["outputTokens"] += out
        b["reasoningTokens"] += rsn; b["cachedInputTokens"] += cr
    models, by_day, by_hour = collections.defaultdict(bucket), collections.defaultdict(bucket), collections.defaultdict(bucket)
    top_calls = []
    try:
        con = sqlite3.connect("file:" + str(db) + "?mode=ro", uri=True, timeout=5)
        try:
            rows = con.execute("SELECT session_id, time_created, data FROM session_message WHERE time_created >= ?", (cut,)).fetchall()
            titles = {r[0]: r[1] for r in con.execute("SELECT id, title FROM session_v2").fetchall()}
        finally:
            con.close()
        for sid, tc, raw in rows:
            try:
                d = json.loads(raw)
            except (ValueError, TypeError):
                continue
            m = d.get("model")
            if not m:
                continue
            tok = d.get("tokens") or {}
            cache = tok.get("cache") or {}
            cost = float(d.get("cost") or 0)
            inp = int(tok.get("input") or 0); out = int(tok.get("output") or 0)
            rsn = int(tok.get("reasoning") or 0); cr = int(cache.get("read") or 0)
            model = f"{m.get('providerID','?')}/{m.get('id','?')}"
            dt = time.strftime("%Y-%m-%d %H:%M", time.localtime(tc / 1000))
            day = dt[:10]; hour = dt[:13] + ":00"
            for table, key in ((models, model), (by_day, day), (by_hour, hour)):
                add(table[key], cost, inp, out, rsn, cr)
            if cost > 0:
                top_calls.append({"at": tc, "time": dt, "sessionId": sid, "task": titles.get(sid, "OpenCode session"), "model": model, "costUsd": cost, "inputTokens": inp, "outputTokens": out + rsn, "cachedInputTokens": cr})
        top_calls.sort(key=lambda x: -x["costUsd"])
        return {
            "available": True, "days": days, "since": cut,
            "totalCost": sum(b["cost"] for b in models.values()),
            "calls": sum(b["calls"] for b in models.values()),
            "byModel": [dict(model=k, **v) for k, v in sorted(models.items(), key=lambda x: -x[1]["cost"])],
            "byDay": [dict(day=k, **v) for k, v in sorted(by_day.items())],
            "byHour": [dict(hour=k, **v) for k, v in sorted(by_hour.items(), key=lambda x: -x[1]["cost"])],
            "topCalls": top_calls[:top],
        }
    except (sqlite3.Error, OSError, ValueError) as err:
        return {"available": False, "byModel": [], "byDay": [], "byHour": [], "topCalls": [], "error": str(err)}


def ready(name, p):
    if name == "ollama":
        try:
            call(p["base"] + "/api/tags", timeout=1.5)
            return True
        except LineError:
            return False
    return bool(p["base"]) if name == "custom" else bool(p["key"])


class Handler(SimpleHTTPRequestHandler):
    max_tokens = 8192
    hosts = set()

    def log_message(self, fmt, *args):
        if "/api/" in str(args[0] if args else ""):
            sys.stderr.write("%s  %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def reply(self, data, status=200):
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def trusted(self):
        """Refuse other websites: this relay can spend your API credit."""
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if host not in self.hosts or (origin and urlparse(origin).netloc != host):
            self.reply({"error": "Requests are only accepted from the house itself."}, 403)
            return False
        return True

    def drain(self):
        """Read (and drop) the request body so a refused request still gets its reply."""
        if getattr(self, "_drained", False):
            return
        self._drained = True
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            size = 0
        if 0 < size <= DRAIN_LIMIT:
            try:
                self.rfile.read(size)
            except OSError:
                pass
        elif size > DRAIN_LIMIT:
            self.close_connection = True

    def body(self):
        if "application/json" not in self.headers.get("Content-Type", ""):
            raise ValueError("Expected a JSON body under 2 MB.")
        size = int(self.headers.get("Content-Length") or 0)
        if size > MAX_BODY:
            raise ValueError("Expected a JSON body under 2 MB.")
        self._drained = True
        data = json.loads(self.rfile.read(size))
        if not isinstance(data, dict):
            raise ValueError("Expected a JSON object.")
        return data

    def preset_path(self):
        m = re.fullmatch(r"/api/presets/([a-z0-9-]{1,50})", urlparse(self.path).path)
        if not m:
            raise ValueError("That preset name is not valid.")
        return PRESETS / (m.group(1) + ".json")

    def guard(self, fn):
        self._drained = False
        try:
            if not self.trusted():
                self.drain()
                return
            fn()
        except LineError as err:
            self.drain()
            self.reply({"error": str(err)}, 502)
        except (ValueError, TypeError, AttributeError, KeyError) as err:
            self.drain()
            self.reply({"error": f"Bad request: {err}"}, 400)
        except OSError as err:
            self.drain()
            self.reply({"error": f"File error: {err.strerror or err}"}, 500)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        # Lets the page tell a running relay from a static host without probing /api on static hosts.
        self.send_header("X-Phalanstere-Relay", "1")
        super().end_headers()

    def do_HEAD(self):
        self.send_error(405)

    def do_GET(self):
        url = urlparse(self.path)
        if not url.path.startswith("/api/"):
            # only the app's own files: never .env, presets or this script
            return super().do_GET() if STATIC.match(url.path) else self.send_error(404)
        self.guard(lambda: self.api_get(url))

    def api_get(self, url):
        ps = providers()
        if url.path == "/api/health":
            self.reply({"app": "phalanstere", "providers": {n: {"ready": ready(n, p)} for n, p in ps.items()}})
        elif url.path == "/api/models":
            p = ps.get(parse_qs(url.query).get("provider", [""])[0])
            if not p:
                raise LineError("Unknown provider.")
            self.reply({"models": list_models(p)})
        elif url.path == "/api/builder-usage":
            limit = int(parse_qs(url.query).get("limit", ["100"])[0] or 100)
            self.reply(opencode_usage(limit))
        elif url.path == "/api/builder-usage/detail":
            qs = parse_qs(url.query)
            days = float(qs.get("days", ["2"])[0] or 2)
            top = int(qs.get("top", ["10"])[0] or 10)
            self.reply(opencode_usage_detail(days, top))
        elif url.path == "/api/presets":
            found = []
            for f in sorted(PRESETS.glob("*.json")) if PRESETS.exists() else []:
                try:
                    data = json.loads(f.read_text(encoding="utf-8"))
                    found.append({"id": f.stem, "name": str(data["name"]), "config": data["config"]})
                except (ValueError, KeyError, TypeError):
                    print(f"Skipped unreadable preset {f.name}", file=sys.stderr)
            self.reply({"presets": found})
        else:
            self.reply({"error": "Not found"}, 404)

    def do_POST(self):
        self.guard(self.api_chat)

    def api_chat(self):
        if self.path != "/api/chat":
            self.drain()
            return self.reply({"error": "Not found"}, 404)
        b = self.body()
        p = providers().get(b.get("provider"))
        if not p or not p["base"]:
            raise LineError("Unknown provider.")
        messages = [{"role": m["role"], "content": str(m["content"])} for m in b["messages"] if m["role"] in ("user", "assistant")]
        t = b.get("temperature")
        text, model = chat(p, str(b["model"]), str(b.get("system") or ""), messages, float(t) if t is not None else None, self.max_tokens)
        self.reply({"text": text, "model": model})

    def do_PUT(self):
        def save():
            path, b = self.preset_path(), self.body()
            PRESETS.mkdir(exist_ok=True)
            path.write_text(json.dumps({"name": str(b["name"])[:60], "config": b["config"]}, indent=2, ensure_ascii=False), encoding="utf-8")
            self.reply({"ok": True})
        self.guard(save)

    def do_DELETE(self):
        def drop():
            self.preset_path().unlink(missing_ok=True)
            self.reply({"ok": True})
        self.guard(drop)


# Windows can map .js to text/plain in the registry, which stops modules loading
Handler.extensions_map = {**Handler.extensions_map, ".js": "text/javascript", ".html": "text/html; charset=utf-8"}


def main():
    ap = argparse.ArgumentParser(description="Serve the Phalanstere and relay messages to model providers.")
    ap.add_argument("--port", type=int, default=8808)
    ap.add_argument("--max-tokens", type=int, default=8192, help="longest answer to allow, thinking included")
    args = ap.parse_args()
    load_env(Path.home() / ".env")
    load_env(HERE / ".env")
    Handler.max_tokens = args.max_tokens
    Handler.hosts = {f"{h}:{args.port}" for h in ("localhost", "127.0.0.1")}
    server = ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=str(PUBLIC)))
    print(f"Phalanstere is open at http://localhost:{args.port}\n")
    for name, p in providers().items():
        print(f"  {name:<10} {'ready' if ready(name, p) else 'no line'}")
    print("\nPress Ctrl+C to close.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nClosed.")


if __name__ == "__main__":
    main()
