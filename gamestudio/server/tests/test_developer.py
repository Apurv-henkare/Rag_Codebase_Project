import http.client
import json
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

from helpers import P1, SITE, Clock, gate

import rag_worker  # noqa: E402  (helpers put the server folder on the path)

FAKE = [sys.executable, str(Path(__file__).with_name("fake_worker.py"))]


class Runner(unittest.TestCase):
    """rag_worker.RagWorker starts developer/worker.py once, keeps it running and talks to it one line at a time."""

    def worker(self, mode="ok", **kw):
        w = rag_worker.RagWorker(FAKE + [mode], **kw)
        self.addCleanup(w.stop)
        return w

    def test_status_starts_the_worker_and_returns_what_the_page_shows(self):
        self.assertEqual(self.worker().status(), {"worker": True, "key": True, "love": False,
                                                  "changed": ["game_project/src/Ball.lua"]})

    def test_one_worker_answers_every_question_so_the_index_is_loaded_once(self):
        w = self.worker()
        first = w.ask("Where is Ball:jump? ✓")
        self.assertEqual(first["echo"], {"op": "ask", "question": "Where is Ball:jump? ✓"})
        self.assertEqual(w.run("answer-1")["echo"], {"op": "run", "id": "answer-1"})
        self.assertEqual(w.ask("again")["pid"], first["pid"])

    def test_a_broken_reply_is_an_error_and_the_worker_is_replaced(self):
        w = self.worker("garbage")
        with self.assertRaises(rag_worker.WorkerError) as e:
            w.ask("x")
        self.assertEqual(e.exception.code, "worker_failed")
        self.assertIsNone(w.proc)

    def test_a_worker_that_stops_is_started_again_on_the_next_request(self):
        w = self.worker()
        with self.assertRaises(rag_worker.WorkerError) as e:
            w.ask("die")
        self.assertEqual(e.exception.code, "worker_failed")
        self.assertTrue(w.ask("x")["ok"])

    def test_a_slow_worker_is_stopped_and_replaced(self):
        w = self.worker(ask_timeout=0.5)
        first = w.ask("x")["pid"]
        t0 = time.monotonic()
        with self.assertRaises(rag_worker.WorkerError) as e:
            w.ask("slow")
        self.assertEqual(e.exception.code, "timeout")
        self.assertLess(time.monotonic() - t0, 4, "the slow worker is stopped, not waited for")
        self.assertNotEqual(w.ask("x")["pid"], first)

    def test_one_request_at_a_time_and_status_still_answers_meanwhile(self):
        w = self.worker(ask_timeout=3)
        w.status()
        t = threading.Thread(target=lambda: self.assertRaises(rag_worker.WorkerError, w.ask, "slow"))
        t.start()
        time.sleep(0.3)
        with self.assertRaises(rag_worker.WorkerError) as e:
            w.ask("second")
        self.assertEqual(e.exception.code, "busy")
        self.assertEqual(w.status(), {"worker": True, "key": True, "love": False,
                                      "changed": ["game_project/src/Ball.lua"], "busy": True})
        t.join()

    def test_without_a_worker_everything_is_unavailable(self):
        w = rag_worker.RagWorker(None)
        self.assertEqual(w.status(), {"worker": False, "error": "unavailable"})
        with self.assertRaises(rag_worker.WorkerError) as e:
            w.ask("x")
        self.assertEqual(e.exception.code, "unavailable")

    def test_for_repo_points_at_the_developer_worker(self):
        w = rag_worker.RagWorker.for_repo(SITE.parent)
        self.assertTrue(w.command[-1].endswith(str(Path("developer/worker.py"))), w.command)
        self.assertTrue(w.cwd.endswith("developer"), w.cwd)
        self.assertIsNone(rag_worker.RagWorker.for_repo(SITE).command, "no developer/ folder there")


class FakeWorker:
    command = ["fake"]

    def __init__(self):
        self.reply, self.error, self.sent = {"ok": True, "message": {"id": "a1"}}, None, []

    def status(self):
        return {"worker": True, "key": True, "love": True, "changed": []}

    def ask(self, question):
        return self._send(("ask", question))

    def run(self, answer_id):
        return self._send(("run", answer_id))

    def _send(self, request):
        self.sent.append(request)
        if self.error:
            raise rag_worker.WorkerError(self.error)
        return self.reply


class DeveloperSpace(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.store = gate.Store(Path(cls.dir.name) / "projects.json")
        cls.store.add(*P1)
        cls.built = Path(cls.dir.name) / "dist"
        (cls.built / "assets").mkdir(parents=True)
        (cls.built / "index.html").write_text("<title>Inflate Code Assistant</title>", "utf-8")
        (cls.built / "assets" / "app.js").write_text("console.log('hi')", "utf-8")
        cls.clock = Clock()
        cls.app = gate.App(SITE, cls.store, now=cls.clock, developer_app=cls.built)
        cls.server = gate.make_server(cls.app, "127.0.0.1", 0)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.dir.cleanup()

    def setUp(self):
        self.app.sessions = gate.Sessions(now=self.clock)
        self.app.dev_quota = gate.Quota(now=self.clock)
        self.app.worker = self.fake = FakeWorker()
        self.app.developer_app = self.built
        self.developer = self.app.sessions.create("project-1", "developer")
        self.product = self.app.sessions.create("project-1", "product")
        self.half = self.app.sessions.create("project-1")

    def req(self, method, path, body=None, cookie=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Content-Type": "application/json"} if body is not None else {}
        if cookie:
            h["Cookie"] = f"gs_session={cookie}"
        h.update(headers or {})
        conn.request(method, path, body=body, headers=h)
        r = conn.getresponse()
        status, hdrs, text = r.status, {k.lower(): v for k, v in r.getheaders()}, r.read().decode("utf-8")
        conn.close()
        return status, hdrs, json.loads(text) if hdrs.get("content-type", "").startswith("application/json") else text

    def post(self, path, payload, cookie="developer", **kw):
        return self.req("POST", path, json.dumps(payload), self.developer if cookie == "developer" else cookie, **kw)

    # ----- the page -----
    def test_the_developer_space_opens_the_code_assistant(self):
        status, h, body = self.req("GET", "/workspace", cookie=self.developer)
        self.assertEqual(status, 200)
        self.assertIn('<iframe class="dash-frame" src="/workspace/developer/"', body)
        self.assertIn("Project 1 · Developer space", body)
        self.assertIn('action="/signout"', body)
        self.assertIn("frame-src 'self'", h["content-security-policy"])
        status, h, body = self.req("GET", "/workspace/developer/", cookie=self.developer)
        self.assertEqual((status, body), (200, "<title>Inflate Code Assistant</title>"))
        self.assertEqual(h["x-frame-options"], "SAMEORIGIN")
        self.assertEqual(h["cache-control"], "no-store")
        self.assertIn("javascript", self.req("GET", "/workspace/developer/assets/app.js", cookie=self.developer)[1]["content-type"])
        self.assertEqual(self.req("GET", "/workspace/developer", cookie=self.developer)[1]["location"], "/workspace/developer/")

    def test_only_developer_sessions_get_the_code_assistant(self):
        for path in ["/workspace/developer/", "/workspace/developer/assets/app.js"]:
            for cookie, where in [(None, "/projects.html"), ("forged-token", "/projects.html"),
                                  (self.half, "/projects/role"), (self.product, "/workspace")]:
                status, h, body = self.req("GET", path, cookie=cookie)
                self.assertEqual((status, h.get("location")), (303, where), (path, where))
                self.assertNotIn("Code Assistant", body)

    def test_the_code_assistant_serves_nothing_outside_its_folder(self):
        for path in ["/workspace/developer/../../server/gate.py", "/workspace/developer/%2e%2e/projects.json",
                     "/workspace/developer/assets/..%2f..%2fprojects.json", "/workspace/developer/.hidden",
                     "/workspace/developer/missing.js", "/workspace/developer/C:%5cWindows%5cwin.ini"]:
            status, _, body = self.req("GET", path, cookie=self.developer)
            self.assertEqual(status, 404, path)
            self.assertNotIn("pbkdf2", body, path)

    def test_without_a_built_app_the_developer_space_says_how_to_build_it(self):
        self.app.developer_app = Path(self.dir.name) / "not-built"
        status, _, body = self.req("GET", "/workspace", cookie=self.developer)
        self.assertEqual(status, 200)
        self.assertIn("Developer space", body)
        self.assertIn("developer/app", body)
        self.assertNotIn("iframe", body)
        self.assertEqual(self.req("GET", "/workspace/developer/", cookie=self.developer)[0], 404)

    # ----- the worker routes -----
    def test_only_developer_sessions_may_use_the_assistant(self):
        for cookie in (None, self.product, self.half):
            self.assertEqual(self.req("GET", "/workspace/developer/status", cookie=cookie)[0], 403)
            for path in ("/workspace/developer/ask", "/workspace/developer/run"):
                status, _, body = self.post(path, {"question": "x", "id": "a1"}, cookie=cookie)
                self.assertEqual((status, body), (403, {"ok": False, "error": "not_allowed"}))
        self.assertEqual(self.fake.sent, [])

    def test_status_comes_from_the_worker(self):
        status, h, body = self.req("GET", "/workspace/developer/status", cookie=self.developer)
        self.assertEqual((status, body), (200, {"worker": True, "key": True, "love": True, "changed": []}))
        self.assertEqual(h["cache-control"], "no-store")
        self.app.worker = None
        self.assertEqual(self.req("GET", "/workspace/developer/status", cookie=self.developer)[2],
                         {"worker": False, "error": "unavailable"})
        self.assertEqual(self.post("/workspace/developer/ask", {"question": "x"})[0], 503)

    def test_only_the_question_or_the_answer_id_is_passed_on(self):
        self.assertEqual(self.post("/workspace/developer/ask", {"question": "Where is Ball:jump?", "op": "run"})[:3:2],
                         (200, {"ok": True, "message": {"id": "a1"}}))
        self.post("/workspace/developer/run", {"id": "a1", "content": "```lua\nos.exit()\n```"})
        self.assertEqual(self.fake.sent, [("ask", "Where is Ball:jump?"), ("run", "a1")])

    def test_requests_from_other_sites_or_forms_are_refused(self):
        path = "/workspace/developer/ask"
        self.assertEqual(self.post(path, {"question": "x"}, headers={"Origin": "http://evil.example"})[0], 403)
        self.assertEqual(self.req("POST", path, "question=x", self.developer,
                                  {"Content-Type": "application/x-www-form-urlencoded"})[0], 415)
        self.assertEqual(self.req("POST", path, "{not json", self.developer)[0], 400)
        self.assertEqual(self.req("POST", path, json.dumps({"question": "x" * 20000}), self.developer)[0], 413)
        self.assertEqual(self.fake.sent, [])

    def test_each_session_may_send_a_limited_number_of_requests_in_ten_minutes(self):
        for _ in range(gate.ASK_LIMIT):
            self.assertEqual(self.post("/workspace/developer/ask", {"question": "x"})[0], 200)
        status, _, body = self.post("/workspace/developer/run", {"id": "a1"})
        self.assertEqual((status, body), (429, {"ok": False, "error": "too_many"}))
        self.clock.t += gate.ASK_WINDOW + 1
        self.assertEqual(self.post("/workspace/developer/ask", {"question": "x"})[0], 200)

    def test_worker_failures_have_codes_and_statuses(self):
        for code, want in [("busy", 503), ("timeout", 504), ("worker_failed", 502), ("unavailable", 503)]:
            self.fake.error = code
            self.assertEqual(self.post("/workspace/developer/ask", {"question": "x"})[:3:2],
                             (want, {"ok": False, "error": code}))
        self.fake.error = None
        for reply, want in [({"ok": False, "error": "bad_input"}, 400), ({"ok": False, "error": "unknown_answer"}, 404),
                            ({"ok": False, "error": "failed", "detail": "no index"}, 502)]:
            self.fake.reply = reply
            self.assertEqual(self.post("/workspace/developer/run", {"id": "a1"})[:3:2], (want, reply))


if __name__ == "__main__":
    unittest.main()
