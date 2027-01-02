"""Tests for the local-only relay. No real API keys, no real provider network:
every provider call goes to an in-process mock server and uses made-up keys."""
import importlib.util
import json
import os
import sqlite3
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("phalanstere_relay", ROOT / "local" / "phalanstere.py")
relay = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(relay)
ORIG_PROVIDERS = relay.providers

UPSTREAM_LOG = []


class Upstream(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, payload, status=200):
        raw = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        UPSTREAM_LOG.append({"method": "GET", "path": self.path, "auth": self.headers.get("Authorization")})
        if self.path == "/openrouter/models":
            self._send({"data": [{"id": "openai/gpt-6.2-sol"}, {"id": "anthropic/claude-opus-5-6"}]})
        elif self.path == "/opencode/models-list":
            self._send({"data": [
                {"id": "big-pickle", "type": "chat", "cost": {"text": {"input": {"price": 0}, "output": {"price": 0}}}},
                {"id": "free-chat-free", "type": "chat", "cost": {"text": {"input": {"price": 0}, "output": {"price": 0}}}},
                {"id": "zero-chat", "type": "chat", "cost": {"text": {"input": {"price": 0}, "output": {"price": 0}}}},
                {"id": "embed-x", "type": "embedding", "cost": {"text": {"input": {"price": 1}, "output": {"price": 1}}}},
                {"id": "paid-sonnet", "type": "chat", "cost": {"text": {"input": {"price": 3}, "output": {"price": 15}}}},
                {"id": "paid-unknown", "type": "chat"},
            ]})
        elif self.path == "/ollama/api/tags":
            self._send({"models": [{"name": "llama-test:latest"}]})
        else:
            self._send({"error": "not found"}, 404)

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length)
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            body = None
        UPSTREAM_LOG.append({"method": "POST", "path": self.path, "auth": self.headers.get("Authorization"), "body": body})
        if self.path in ("/openrouter/chat/completions", "/opencode/chat/completions"):
            who = self.path.split("/")[1]
            self._send({"model": body.get("model", "?"), "choices": [{"message": {"role": "assistant", "content": f"Relay says hi via {who}"}}]})
        else:
            self._send({"error": "not found"}, 404)


class RelayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        cls.mock_base = f"http://127.0.0.1:{cls.upstream.server_address[1]}"
        threading.Thread(target=cls.upstream.serve_forever, daemon=True).start()

        cls.relay = ThreadingHTTPServer(("127.0.0.1", 0), partial(relay.Handler, directory=str(relay.PUBLIC)))
        cls.relay_port = cls.relay.server_address[1]
        relay.Handler.hosts = {f"localhost:{cls.relay_port}", f"127.0.0.1:{cls.relay_port}"}
        threading.Thread(target=cls.relay.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.relay_port}"

        cls.mock_providers = {
            "openrouter": {"kind": "openai", "base": cls.mock_base + "/openrouter", "key": "sk-or-test-only"},
            "opencode": {"kind": "openai", "base": cls.mock_base + "/opencode", "key": "oc-test-only", "models": cls.mock_base + "/opencode/models-list"},
            "ollama": {"kind": "ollama", "base": cls.mock_base + "/ollama", "key": ""},
        }
        cls._orig_providers = ORIG_PROVIDERS
        relay.providers = lambda: cls.mock_providers

    @classmethod
    def tearDownClass(cls):
        relay.providers = cls._orig_providers
        for srv in (cls.relay, cls.upstream):
            srv.shutdown()
            srv.server_close()

    def setUp(self):
        UPSTREAM_LOG.clear()

    def request(self, method, path, body=None, headers=None, base=None):
        data = None
        hdrs = dict(headers or {})
        if body is not None:
            if isinstance(body, (dict, list)):
                data = json.dumps(body).encode()
                hdrs.setdefault("Content-Type", "application/json")
            else:
                data = body if isinstance(body, bytes) else body.encode()
        req = urllib.request.Request((base or self.base) + path, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as res:
                return res.status, dict(res.headers), res.read()
        except urllib.error.HTTPError as err:
            return err.code, dict(err.headers), err.read()

    # ---- set-up guards -------------------------------------------------

    def test_relay_binds_only_loopback_and_trusts_only_local_hosts(self):
        source = (ROOT / "local" / "phalanstere.py").read_text(encoding="utf-8")
        self.assertIn('ThreadingHTTPServer(("127.0.0.1", args.port)', source)
        self.assertIn('for h in ("localhost", "127.0.0.1")', source)
        self.assertIn("if host not in self.hosts or (origin and urlparse(origin).netloc != host)", source)
        # the live test server is on loopback too
        self.assertEqual(self.relay.server_address[0], "127.0.0.1")

    def test_host_and_origin_checks_are_enforced_on_api_routes(self):
        status, _, body = self.request("GET", "/api/health", headers={"Host": "evil.example"})
        self.assertEqual(status, 403)
        self.assertIn("only accepted from the house itself", json.loads(body)["error"])

        status, _, _ = self.request("GET", "/api/health", headers={"Origin": "http://evil.example"})
        self.assertEqual(status, 403)
        self.assertEqual(UPSTREAM_LOG, [])

        # a different local port is still another origin
        status, _, _ = self.request("GET", "/api/health", headers={"Origin": "http://localhost:9999"})
        self.assertEqual(status, 403)

        # matching Origin (netloc equals Host) is accepted
        status, _, body = self.request("GET", "/api/health", headers={"Origin": self.base})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["app"], "phalanstere")

        # no Origin header (same-origin GET from a browser, curl, tests) is accepted
        status, _, _ = self.request("GET", "/api/health")
        self.assertEqual(status, 200)

        # refused before the body is read or a provider is called
        status, _, _ = self.request("POST", "/api/chat", body={"provider": "openrouter", "model": "x", "messages": []}, headers={"Origin": "http://evil.example"})
        self.assertEqual(status, 403)
        status, _, _ = self.request("POST", "/api/chat", body={"provider": "openrouter", "model": "x", "messages": []}, headers={"Host": "localhost.evil.example"})
        self.assertEqual(status, 403)
        self.assertEqual([r for r in UPSTREAM_LOG if r["method"] == "POST"], [])
        # HEAD is not allowed
        status, _, _ = self.request("HEAD", "/api/health")
        self.assertEqual(status, 405)

    def test_health_and_models_work_for_both_new_routes(self):
        status, _, body = self.request("GET", "/api/health")
        self.assertEqual(status, 200)
        health = json.loads(body)
        self.assertEqual(health["providers"]["openrouter"]["ready"], True)
        self.assertEqual(health["providers"]["opencode"]["ready"], True)
        self.assertEqual(health["providers"]["ollama"]["ready"], True)
        self.assertNotIn("sk-or-test-only", body.decode())
        self.assertNotIn("oc-test-only", body.decode())

        status, _, body = self.request("GET", "/api/models?provider=openrouter")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["models"], ["anthropic/claude-opus-5-6", "openai/gpt-6.2-sol"])
        self.assertTrue(any(r["path"] == "/openrouter/models" and r["auth"] == "Bearer sk-or-test-only" for r in UPSTREAM_LOG))

        status, _, body = self.request("GET", "/api/models?provider=opencode")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["models"], ["paid-sonnet", "paid-unknown"], "free and non-chat OpenCode models are never listed")
        self.assertTrue(any(r["path"] == "/opencode/models-list" and r["auth"] == "Bearer oc-test-only" for r in UPSTREAM_LOG))

        status, _, body = self.request("GET", "/api/models?provider=ollama")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["models"], ["llama-test:latest"])

    def test_chat_through_openrouter_route(self):
        payload = {
            "provider": "openrouter", "model": "openai/gpt-6.2-sol", "system": "You are Ada.",
            "messages": [{"role": "user", "content": "Hello"}, {"role": "note", "content": "skip"}], "temperature": 0.4,
        }
        status, _, body = self.request("POST", "/api/chat", body=payload, headers={"Origin": self.base})
        self.assertEqual(status, 200)
        out = json.loads(body)
        self.assertEqual(out["text"], "Relay says hi via openrouter")
        self.assertEqual(out["model"], "openai/gpt-6.2-sol")
        self.assertNotIn("sk-or-test-only", body.decode())
        hit = [r for r in UPSTREAM_LOG if r["path"] == "/openrouter/chat/completions"][0]
        self.assertEqual(hit["auth"], "Bearer sk-or-test-only")
        self.assertEqual(hit["body"]["messages"], [{"role": "system", "content": "You are Ada."}, {"role": "user", "content": "Hello"}])
        self.assertEqual(hit["body"]["temperature"], 0.4)
        self.assertEqual(hit["body"]["max_tokens"], relay.Handler.max_tokens)

        # OpenClaw double-prefixed openrouter/openrouter/free normalizes to openrouter/free for OpenRouter
        payload_free = {
            "provider": "openrouter", "model": "openrouter/openrouter/free", "system": "You are Sherlock.",
            "messages": [{"role": "user", "content": "Status?"}],
        }
        status2, _, body2 = self.request("POST", "/api/chat", body=payload_free, headers={"Origin": self.base})
        self.assertEqual(status2, 200)
        hit2 = [r for r in UPSTREAM_LOG if r["path"] == "/openrouter/chat/completions"][-1]
        self.assertEqual(hit2["body"]["model"], "openrouter/free")

    def test_chat_through_opencode_route_and_provider_name_is_the_only_selector(self):
        payload = {"provider": "opencode", "model": "paid-sonnet", "system": "S", "messages": [{"role": "user", "content": "Hi"}]}
        status, _, body = self.request("POST", "/api/chat", body=payload)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["text"], "Relay says hi via opencode")
        hit = [r for r in UPSTREAM_LOG if r["path"] == "/opencode/chat/completions"][0]
        self.assertEqual(hit["auth"], "Bearer oc-test-only")
        self.assertEqual(hit["body"]["model"], "paid-sonnet")

        # The browser cannot point the relay at another URL: only the provider name counts.
        payload2 = {**payload, "base": "http://evil.example/v1", "url": "http://evil.example/v1"}
        status, _, _ = self.request("POST", "/api/chat", body=payload2)
        self.assertEqual(status, 200)
        self.assertTrue(all(r["path"] in ("/opencode/chat/completions", "/openrouter/chat/completions", "/ollama/api/tags") or r["path"].endswith("/models-list") for r in UPSTREAM_LOG))

    def test_bad_chat_requests_are_rejected_cleanly(self):
        status, _, body = self.request("POST", "/api/chat", body={"provider": "nope", "model": "x", "messages": []})
        self.assertEqual(status, 502)
        self.assertIn("Unknown provider", json.loads(body)["error"])
        status, _, _ = self.request("POST", "/api/chat", body={"provider": "openrouter", "model": "x", "messages": []}, headers={"Content-Type": "text/plain"})
        self.assertEqual(status, 400)
        status, _, body = self.request("POST", "/api/chat", body=b"{not json", headers={"Content-Type": "application/json"})
        self.assertEqual(status, 400)
        self.assertIn("Bad request", json.loads(body)["error"])
        self.assertEqual([r for r in UPSTREAM_LOG if r["method"] == "POST"], [])

    def test_static_files_are_whitelisted_and_secrets_are_not_served(self):
        for path, needle in [("/", b"Content-Security-Policy"), ("/index.html", b"importmap"), ("/example-config.json", b"agents"),
                             ("/js/main.js", b"import"), ("/js/lines.js", b"export"), ("/js/accounts/openrouter.js", b"browserAvailable"),
                             ("/js/accounts/common.js", b"readCompletion"), ("/vendor/three.module.min.js", b"REVISION"),
                             ("/vendor/OrbitControls.js", b"OrbitControls")]:
            status, raw_headers, body = self.request("GET", path)
            headers = {k.lower(): v for k, v in raw_headers.items()}
            self.assertEqual(status, 200, path)
            self.assertIn(needle, body, path)
            self.assertEqual(headers.get("x-content-type-options"), "nosniff")
            if path.endswith(".js"):
                self.assertIn("javascript", headers.get("content-type", ""), path)

        for path in ["/local/phalanstere.py", "/.env", "/local/.env", "/presets/secret.json", "/local/presets/secret.json",
                     "/docs/public-spec.md", "/package.json", "/README.md", "/LICENSE", "/js/../local/phalanstere.py", "/js/%2e%2e/local/phalanstere.py",
                     "/vendor/three-LICENSE.txt"]:
            status, _, body = self.request("GET", path)
            self.assertEqual(status, 404, path)
            self.assertNotIn(b"OPENROUTER_API_KEY", body, path)

        # static files are public (served without the Origin check); only /api is trusted
        status, headers, _ = self.request("GET", "/", headers={"Origin": "http://elsewhere.example"})
        self.assertEqual(status, 200)
        self.assertEqual({k.lower(): v for k, v in headers.items()}.get("x-phalanstere-relay"), "1")
        # the page finds the relay through this header, never by requesting /api on a static host
        status, headers, _ = self.request("GET", "/api/health")
        self.assertEqual({k.lower(): v for k, v in headers.items()}.get("x-phalanstere-relay"), "1")

    def test_builder_usage_reads_opencode_sessions_read_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            db = home / ".local/share/opencode/opencode.db"
            db.parent.mkdir(parents=True)
            con = sqlite3.connect(db)
            con.execute("CREATE TABLE session_v2 (id TEXT, title TEXT, model TEXT, cost REAL, tokens_input INTEGER, tokens_output INTEGER, tokens_reasoning INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER, time_created INTEGER, time_updated INTEGER)")
            con.execute("INSERT INTO session_v2 VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                        ("ses_mock", "Small OpenCode task", '{"id":"big-pickle","providerID":"opencode"}', 0.0025, 1000, 200, 50, 300, 10, 1798700000000, 1798700100000))
            con.commit()
            con.close()
            with mock.patch.object(relay.Path, "home", return_value=home):
                status, _, body = self.request("GET", "/api/builder-usage?limit=5")
            self.assertEqual(status, 200)
            data = json.loads(body)
            self.assertEqual(data["available"], True)
            self.assertEqual(len(data["entries"]), 1)
            e = data["entries"][0]
            self.assertEqual(e["task"], "Small OpenCode task")
            self.assertEqual(e["model"], "big-pickle")
            self.assertEqual(e["costUsd"], 0.0025)
            self.assertEqual(e["outputTokens"], 250)
            self.assertEqual(e["cachedInputTokens"], 300)
            self.assertNotIn("sk-", body.decode())
            # cross-origin reads are refused
            with mock.patch.object(relay.Path, "home", return_value=home):
                status, _, _ = self.request("GET", "/api/builder-usage", headers={"Origin": "http://evil.example"})
            self.assertEqual(status, 403)

    def test_builder_usage_detail_returns_aggregates_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            db = home / ".local/share/opencode/opencode.db"
            db.parent.mkdir(parents=True)
            con = sqlite3.connect(db)
            con.execute("CREATE TABLE session_v2 (id TEXT, title TEXT, model TEXT, cost REAL, tokens_input INTEGER, tokens_output INTEGER, tokens_reasoning INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER, time_created INTEGER, time_updated INTEGER)")
            con.execute("CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT)")
            now = int(__import__("time").time() * 1000)
            con.execute("INSERT INTO session_v2 VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                        ("ses_mock", "Small OpenCode task", '{"id":"big-pickle","providerID":"opencode"}', 0.005, 100, 20, 5, 50, 0, now - 1000, now))
            con.execute("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)",
                        ("msg_mock", "ses_mock", "assistant", 1, now - 1000, now - 1000,
                         json.dumps({"model": {"id": "muse-spark-1.1", "providerID": "meta"}, "cost": 0.005,
                                     "tokens": {"input": 100, "output": 20, "reasoning": 5, "cache": {"read": 50, "write": 0}},
                                     "content": [{"type": "text", "text": "SECRET_MESSAGE_TEXT"}]})))
            con.commit()
            con.close()
            with mock.patch.object(relay.Path, "home", return_value=home):
                status, _, body = self.request("GET", "/api/builder-usage/detail?days=2&top=5")
            self.assertEqual(status, 200)
            data = json.loads(body)
            self.assertEqual(data["available"], True)
            self.assertEqual(data["totalCost"], 0.005)
            self.assertEqual(data["byModel"][0]["model"], "meta/muse-spark-1.1")
            self.assertEqual(data["byModel"][0]["reasoningTokens"], 5)
            self.assertEqual(data["byModel"][0]["cachedInputTokens"], 50)
            self.assertEqual(data["topCalls"][0]["task"], "Small OpenCode task")
            self.assertNotIn("SECRET_MESSAGE_TEXT", body.decode())
            self.assertNotIn("sk-", body.decode())
            with mock.patch.object(relay.Path, "home", return_value=home):
                status, _, _ = self.request("GET", "/api/builder-usage/detail", headers={"Origin": "http://evil.example"})
            self.assertEqual(status, 403)

    def test_create_and_delete_preset_in_the_local_presets_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            old = relay.PRESETS
            relay.PRESETS = Path(tmp)
            try:
                status, _, body = self.request("PUT", "/api/presets/my-house", body={"name": "My House", "config": {"name": "My House"}})
                self.assertEqual(status, 200)
                self.assertTrue((Path(tmp) / "my-house.json").exists())
                status, _, body = self.request("GET", "/api/presets")
                self.assertEqual(status, 200)
                self.assertEqual(json.loads(body)["presets"][0]["name"], "My House")
                status, _, _ = self.request("PUT", "/api/presets/..%2Fevil", body={"name": "x", "config": {}})
                self.assertEqual(status, 400)
                status, _, _ = self.request("DELETE", "/api/presets/my-house")
                self.assertEqual(status, 200)
                self.assertFalse((Path(tmp) / "my-house.json").exists())
                # cross-origin writes are refused and write nothing
                status, _, _ = self.request("PUT", "/api/presets/evil", body={"name": "x", "config": {}}, headers={"Origin": "http://evil.example"})
                self.assertEqual(status, 403)
                self.assertFalse((Path(tmp) / "evil.json").exists())
            finally:
                relay.PRESETS = old

    # ---- pure helpers --------------------------------------------------

    def test_opencode_paid_model_filter(self):
        paid = relay.opencode_paid_model
        self.assertFalse(paid({"id": "big-pickle", "type": "chat", "cost": {"text": {"input": {"price": 5}, "output": {"price": 5}}}}))
        self.assertFalse(paid({"id": "x-free", "type": "chat"}))
        self.assertFalse(paid({"id": "zero", "type": "chat", "cost": {"text": {"input": {"price": 0}, "output": {"price": 0}}}}))
        self.assertFalse(paid({"id": "embed", "type": "embedding"}))
        self.assertFalse(paid({"id": ""}))
        self.assertFalse(paid(None))
        self.assertTrue(paid({"id": "paid", "type": "chat", "cost": {"text": {"input": {"price": 1}, "output": {"price": 2}}}}))
        self.assertTrue(paid({"id": "paid-unknown", "type": "chat"}))
        self.assertTrue(paid({"id": "paid-weird", "type": "chat", "cost": {"text": {"input": {"price": "n/a"}}}}))
        self.assertTrue(paid({"id": "only-output-paid", "type": "chat", "cost": {"text": {"input": {"price": 0}, "output": {"price": 0.2}}}}))

    def test_providers_read_openrouter_and_opencode_from_the_environment(self):
        env = {
            "OPENROUTER_API_KEY": "sk-or-env-test", "OPENCODE_API_KEY": "oc-env-test",
            "OPENCODE_BASE_URL": "https://opencode.example/inference/openai/v1", "OPENCODE_MODELS_URL": "https://opencode.example/inference/v1/models",
            "OPENROUTER_BASE_URL": "https://or.example/api/v1",
        }
        with mock.patch.dict(os.environ, env, clear=False):
            ps = ORIG_PROVIDERS()
        self.assertEqual(ps["openrouter"]["kind"], "openai")
        self.assertEqual(ps["openrouter"]["base"], "https://or.example/api/v1")
        self.assertEqual(ps["openrouter"]["key"], "sk-or-env-test")
        self.assertEqual(ps["opencode"]["kind"], "openai")
        self.assertEqual(ps["opencode"]["key"], "oc-env-test")
        self.assertEqual(ps["opencode"]["base"], "https://opencode.example/inference/openai/v1")
        self.assertEqual(ps["opencode"]["models"], "https://opencode.example/inference/v1/models")

    def test_default_openrouter_and_opencode_endpoints(self):
        # read defaults from a cleared environment without touching the real one
        saved = {k: os.environ.pop(k) for k in list(os.environ) if k.startswith(("OPENROUTER_", "OPENCODE_"))}
        try:
            ps = ORIG_PROVIDERS()
            self.assertEqual(ps["openrouter"]["base"], "https://openrouter.ai/api/v1")
            self.assertEqual(ps["opencode"]["base"], "https://opencode.ai/inference/openai/v1")
            self.assertEqual(ps["opencode"]["models"], "https://opencode.ai/inference/v1/models")
            self.assertEqual(ps["openrouter"]["key"], "")
            self.assertEqual(ps["opencode"]["key"], "")
            self.assertFalse(relay.ready("openrouter", ps["openrouter"]))
            self.assertFalse(relay.ready("opencode", ps["opencode"]))
        finally:
            os.environ.update(saved)

    def test_load_env_file_does_not_override_existing_variables(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / ".env"
            path.write_text("# comment\nPHALANSTERE_T_A=one\nexport PHALANSTERE_T_B='two words'\nPHALANSTERE_T_C=three\n", encoding="utf-8-sig")
            with mock.patch.dict(os.environ, {"PHALANSTERE_T_C": "already"}, clear=True):
                relay.load_env(path)
                self.assertEqual(os.environ["PHALANSTERE_T_A"], "one")
                self.assertEqual(os.environ["PHALANSTERE_T_B"], "two words")
                self.assertEqual(os.environ["PHALANSTERE_T_C"], "already")
            relay.load_env(Path(tmp) / "missing.env")  # no error


if __name__ == "__main__":
    unittest.main()
