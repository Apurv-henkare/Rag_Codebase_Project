import http.client
import json
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

from helpers import P1, SERVER, SITE, Clock, gate

import agent  # noqa: E402  (helpers put the server folder on the path)

FAKE = [sys.executable, str(Path(__file__).with_name("fake_agent.py"))]


class Runner(unittest.TestCase):
    """agent.Agent starts the agent program once per question and reads one JSON line back."""

    def test_status_asks_the_program_without_calling_the_model(self):
        self.assertEqual(agent.Agent(FAKE + ["ok"]).status(), {"agent": True, "model": "m-fake"})
        self.assertEqual(agent.Agent(FAKE + ["nokey"]).status(), {"agent": False, "model": "m-fake"})
        self.assertEqual(agent.Agent(None).status(), {"agent": False, "model": None})

    def test_an_unavailable_agent_is_checked_again_later_so_a_new_key_is_picked_up(self):
        clock = Clock()
        a = agent.Agent(FAKE + ["nokey"], now=clock, recheck=30)
        self.assertFalse(a.status()["agent"])
        a.command = FAKE + ["ok"]
        clock.t += 10
        self.assertFalse(a.status()["agent"], "not checked again yet")
        clock.t += 25
        self.assertTrue(a.status()["agent"])

    def test_ask_sends_the_question_and_returns_the_reply(self):
        out = agent.Agent(FAKE + ["ok"]).ask({"q": "Is it free? ✓"})
        self.assertEqual(out["echo"], {"q": "Is it free? ✓"})

    def test_a_broken_reply_or_a_slow_agent_is_an_error_with_a_code(self):
        with self.assertRaises(agent.AgentError) as e:
            agent.Agent(FAKE + ["garbage"]).ask({"q": "x"})
        self.assertEqual(e.exception.code, "agent_failed")
        t0 = time.monotonic()
        with self.assertRaises(agent.AgentError) as e:
            agent.Agent(FAKE + ["sleep"], timeout=0.5).ask({"q": "x"})
        self.assertEqual(e.exception.code, "timeout")
        self.assertLess(time.monotonic() - t0, 4, "the slow program is stopped, not waited for")

    def test_only_a_few_questions_run_at_once(self):
        a = agent.Agent(FAKE + ["sleep"], timeout=3, slots=1)
        t = threading.Thread(target=lambda: self.assertRaises(agent.AgentError, a.ask, {"q": "first"}))
        t.start()
        time.sleep(0.3)
        with self.assertRaises(agent.AgentError) as e:
            a.ask({"q": "second"})
        self.assertEqual(e.exception.code, "busy")
        t.join()

    def test_for_repo_points_at_the_dashboard_agent(self):
        a = agent.Agent.for_repo(SITE.parent)
        if a.command:
            self.assertTrue(a.command[-1].endswith(str(Path("business/dashboard/src/rag/agent/cli.mjs"))), a.command)


class FakeAgent:
    def __init__(self):
        self.available, self.reply, self.error, self.asked = True, {"ok": True, "ids": []}, None, []

    def status(self):
        return {"agent": self.available, "model": "m-fake" if self.available else None}

    def ask(self, payload):
        self.asked.append(payload)
        if self.error:
            raise agent.AgentError(self.error)
        return self.reply


class AskRoute(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.store = gate.Store(Path(cls.dir.name) / "projects.json")
        cls.store.add(*P1)
        cls.clock = Clock()
        cls.app = gate.App(SITE, cls.store, now=cls.clock)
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
        self.app.quota = gate.Quota(now=self.clock)
        self.app.agent = self.fake = FakeAgent()
        self.product = self.app.sessions.create("project-1", "product")
        self.developer = self.app.sessions.create("project-1", "developer")

    def req(self, method, path="/workspace/ask", body=None, cookie=None, headers=None):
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

    def ask(self, payload, cookie="product", **kw):
        return self.req("POST", body=json.dumps(payload), cookie=self.product if cookie == "product" else cookie, **kw)

    def test_the_product_page_can_see_whether_the_agent_is_on(self):
        status, h, body = self.req("GET", cookie=self.product)
        self.assertEqual((status, body), (200, {"agent": True, "model": "m-fake"}))
        self.assertEqual(h["cache-control"], "no-store")
        self.fake.available = False
        self.assertEqual(self.req("GET", cookie=self.product)[2], {"agent": False, "model": None})

    def test_without_an_agent_configured_the_page_is_told_it_is_off(self):
        self.app.agent = None
        self.assertEqual(self.req("GET", cookie=self.product)[2], {"agent": False, "model": None})
        self.assertEqual(self.ask({"q": "x"})[0], 503)

    def test_only_product_sessions_may_ask(self):
        for cookie in (None, self.developer, self.app.sessions.create("project-1")):
            self.assertEqual(self.req("GET", cookie=cookie)[0], 403)
            status, _, body = self.ask({"q": "x"}, cookie=cookie)
            self.assertEqual((status, body), (403, {"ok": False, "error": "not_allowed"}))
        self.assertEqual(self.fake.asked, [])

    def test_a_question_is_passed_to_the_agent_and_its_reply_returned(self):
        self.fake.reply = {"ok": True, "ids": ["theme:too many ads"], "result": {"label": "verified"}}
        status, h, body = self.ask({"q": "Do players complain about ads?", "history": [], "prevEntities": []})
        self.assertEqual((status, body), (200, self.fake.reply))
        self.assertEqual(self.fake.asked, [{"q": "Do players complain about ads?", "history": [], "prevEntities": [], "prevIds": []}])
        self.assertEqual(h["cache-control"], "no-store")
        self.assertEqual(h["x-content-type-options"], "nosniff")

    def test_only_the_question_fields_are_passed_on(self):
        self.ask({"q": "x", "history": [{"q": "a", "answer": "b"}], "prevEntities": ["game:ballz"], "prevIds": ["theme:too many ads"],
                  "model": "other", "apiKey": "steal"})
        self.assertEqual(self.fake.asked[-1], {"q": "x", "history": [{"q": "a", "answer": "b"}], "prevEntities": ["game:ballz"],
                                               "prevIds": ["theme:too many ads"]})

    def test_requests_from_other_sites_or_forms_are_refused(self):
        self.assertEqual(self.ask({"q": "x"}, headers={"Origin": "http://evil.example"})[0], 403)
        self.assertEqual(self.ask({"q": "x"}, headers={"Origin": f"http://127.0.0.1:{self.port}"})[0], 200)
        self.assertEqual(self.req("POST", body="q=x", cookie=self.product, headers={"Content-Type": "application/x-www-form-urlencoded"})[0], 415)
        self.assertEqual(self.req("POST", body="{not json", cookie=self.product)[0], 400)
        self.assertEqual(self.req("POST", body='["a list"]', cookie=self.product)[0], 400)
        self.assertEqual(self.req("POST", body=json.dumps({"q": "x" * 20000}), cookie=self.product)[0], 413)
        self.assertEqual(len(self.fake.asked), 1)

    def test_each_session_may_ask_a_limited_number_of_questions_in_ten_minutes(self):
        for _ in range(gate.ASK_LIMIT):
            self.assertEqual(self.ask({"q": "x"})[0], 200)
        status, _, body = self.ask({"q": "x"})
        self.assertEqual((status, body), (429, {"ok": False, "error": "too_many"}))
        self.clock.t += gate.ASK_WINDOW + 1
        self.assertEqual(self.ask({"q": "x"})[0], 200)

    def test_agent_failures_have_codes_and_statuses(self):
        for code, want in [("busy", 503), ("timeout", 504), ("agent_failed", 502)]:
            self.fake.error = code
            self.assertEqual(self.ask({"q": "x"})[:3:2], (want, {"ok": False, "error": code}))
        self.fake.error = None
        self.fake.reply = {"ok": False, "error": "rate_limited"}
        self.assertEqual(self.ask({"q": "x"})[0], 502)
        self.fake.reply = {"ok": False, "error": "bad_input", "message": "question is empty"}
        self.assertEqual(self.ask({"q": ""})[0], 400)


if __name__ == "__main__":
    unittest.main()
