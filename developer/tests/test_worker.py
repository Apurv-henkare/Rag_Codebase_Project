"""worker.py turns rag.ask() and the sandbox into the JSON the developer page shows.
Run from developer/:  python -m unittest discover -s tests
The RAG, the sandbox and the cache are stand-ins here, so no index, key or game is needed."""

import json
import subprocess
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

DEVELOPER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DEVELOPER))

import config  # noqa: E402
import worker  # noqa: E402

CODE = "Here it is.\n```lua\nfunction Ball:jump()\nend\n```"


class FakeCache:
    API_CALLS = {"count": 0}


class FakeRag:
    def __init__(self, answer=CODE, answer_type="write_code", fail=None, fixed="fixed```lua\nx()\n```"):
        self.answer, self.answer_type, self.fail, self.fixed = answer, answer_type, fail, fixed
        self.repairs = []

    def ask(self, question):
        FakeCache.API_CALLS["count"] += 3
        if self.fail:
            raise RuntimeError(self.fail)
        return {"plan": SimpleNamespace(answer_type=self.answer_type, search_in="code"), "answer": self.answer,
                "sources": ["[1] 📄 src/Ball.lua:1-2"], "uses": ["Ball:jump"],
                "snippets": [("[1] src/Ball.lua:1-2", "function Ball:jump()\nend", "lua")],
                "problems": [], "agent_steps": ["search_code('jump')"],
                "question": question + " (Inflate part)", "chunks": [{"text": "t", "metadata": {}}]}

    def repair_answer(self, question, chunks, old_answer, game_error):
        FakeCache.API_CALLS["count"] += 1
        self.repairs.append((question, chunks, old_answer, game_error))
        return self.fixed


class FakeSandbox:
    def __init__(self, statuses=("ok",)):
        self.statuses, self.ran = list(statuses), []

    def run_in_game(self, answer):
        self.ran.append(answer)
        status = self.statuses.pop(0)
        return {"status": status, "message": status + " message", "changes": ["replaced Ball:jump"],
                "output": "GAME ERROR: boom" if status == "crash" else ""}

    def build_for_browser(self, answer, play_id):
        self.ran.append(answer)
        status = self.statuses.pop(0)
        return {"status": status, "message": status + " message", "changes": ["replaced Ball:jump"],
                "output": "", "folder": play_id if status == "built" else ""}


def make(rag=None, sandbox=None, run_mode="window", play_server=lambda: None):
    return worker.Worker(rag=rag or FakeRag(), sandbox=sandbox or FakeSandbox(), cache=FakeCache,
                         changed_files=lambda: ["game_project/src/Ball.lua"], run_mode=run_mode,
                         play_server=play_server)


class Ask(unittest.TestCase):
    def test_an_answer_carries_everything_the_old_page_showed(self):
        reply = make().ask("  Make the ball jump higher  ")
        self.assertTrue(reply["ok"])
        m = reply["message"]
        self.assertEqual(m["content"], CODE)
        self.assertEqual(m["sources"], ["[1] 📄 src/Ball.lua:1-2"])
        self.assertEqual(m["uses"], ["Ball:jump"])
        self.assertEqual(m["snippets"], [{"label": "[1] src/Ball.lua:1-2", "text": "function Ball:jump()\nend", "language": "lua"}])
        self.assertEqual(m["agent_steps"], ["search_code('jump')"])
        self.assertEqual((m["type"], m["search_in"], m["calls"], m["can_run"]), ("write_code", "code", 3, True))
        self.assertGreaterEqual(m["seconds"], 0)
        json.dumps(reply)  # everything can be sent as JSON

    def test_only_checked_new_code_can_be_run(self):
        self.assertTrue(worker.can_run("write_code", CODE))
        self.assertFalse(worker.can_run("explain", CODE))
        self.assertFalse(worker.can_run("write_code", "No code here."))
        self.assertFalse(worker.can_run("write_code", config.NOT_RELIABLE))
        self.assertFalse(worker.can_run("write_code", config.NOT_FOUND))
        w = make(rag=FakeRag(answer="It bounces [1].", answer_type="explain"))
        m = w.ask("What happens when the ball hits a wall?")["message"]
        self.assertFalse(m["can_run"])
        self.assertEqual(w.run(m["id"]), {"ok": False, "error": "unknown_answer"})

    def test_a_rag_error_is_reported_with_its_text(self):
        reply = make(rag=FakeRag(fail="no index found")).ask("x")
        self.assertEqual((reply["ok"], reply["error"], reply["detail"], reply["calls"]), (False, "failed", "no index found", 3))

    def test_empty_or_huge_questions_are_refused(self):
        for q in ["", "   ", None, 5, "x" * (worker.MAX_QUESTION + 1)]:
            self.assertEqual(make().ask(q), {"ok": False, "error": "bad_input"}, q)


class Run(unittest.TestCase):
    def test_code_that_runs_is_not_repaired(self):
        sandbox = FakeSandbox(["ok"])
        w = make(sandbox=sandbox)
        m = w.ask("q")["message"]
        reply = w.run(m["id"])
        self.assertEqual(reply["run"]["status"], "ok")
        self.assertEqual((reply["calls"], "fixed" in reply), (0, False))
        self.assertEqual(sandbox.ran, [CODE])

    def test_a_crash_is_sent_to_gemini_once_and_the_fix_is_run(self):
        rag, sandbox = FakeRag(), FakeSandbox(["crash", "ok"])
        w = make(rag, sandbox)
        m = w.ask("q")["message"]
        reply = w.run(m["id"])
        self.assertEqual(rag.repairs, [("q (Inflate part)", [{"text": "t", "metadata": {}}], CODE, "GAME ERROR: boom")])
        self.assertEqual((reply["fixed"], reply["fixed_run"]["status"], reply["calls"]), (rag.fixed, "ok", 1))
        self.assertEqual(sandbox.ran, [CODE, rag.fixed])

    def test_a_fix_that_fails_the_checks_is_not_run(self):
        sandbox = FakeSandbox(["crash"])
        w = make(FakeRag(fixed=""), sandbox)
        reply = w.run(w.ask("q")["message"]["id"])
        self.assertEqual((reply["fixed"], "fixed_run" in reply, len(sandbox.ran)), ("", False, 1))

    def test_unknown_ids_and_old_answers_cannot_be_run(self):
        w = make()
        self.assertEqual(w.run("made-up"), {"ok": False, "error": "unknown_answer"})
        self.assertEqual(w.run(None), {"ok": False, "error": "unknown_answer"})
        first = w.ask("q")["message"]["id"]
        for _ in range(worker.KEEP_ANSWERS):
            w.ask("q")
        self.assertNotIn(first, w.answers)


class Browser(unittest.TestCase):
    def test_a_built_game_gets_an_address_and_the_server_starts_once(self):
        started = []
        w = make(sandbox=FakeSandbox(["built", "built"]), run_mode="browser",
                 play_server=lambda: started.append(1))
        m = w.ask("q")["message"]
        first = w.run(m["id"])
        w.run(m["id"])
        self.assertEqual(first["run"]["play_url"], "http://127.0.0.1:" + str(worker.config.PLAY_PORT) + "/" + m["id"] + "/")
        self.assertEqual((first["calls"], "fixed" in first, len(started)), (0, False, 1))

    def test_a_failed_build_has_no_address(self):
        w = make(sandbox=FakeSandbox(["build_failed"]), run_mode="browser")
        reply = w.run(w.ask("q")["message"]["id"])
        self.assertEqual((reply["run"]["status"], "play_url" in reply["run"]), ("build_failed", False))

    def test_a_server_that_cannot_start_is_reported(self):
        w = make(sandbox=FakeSandbox(["built"]), run_mode="browser", play_server=lambda: "port busy")
        reply = w.run(w.ask("q")["message"]["id"])
        self.assertEqual((reply["run"]["status"], reply["run"]["message"]), ("build_failed", "port busy"))


class Protocol(unittest.TestCase):
    def test_requests_are_routed_and_bad_ones_refused(self):
        w = make()
        self.assertEqual(w.handle({"op": "status"})["changed"], ["game_project/src/Ball.lua"])
        self.assertTrue(w.handle({"op": "ask", "question": "q"})["ok"])
        for bad in [None, [], {"op": "delete"}, {}]:
            self.assertEqual(w.handle(bad), {"ok": False, "error": "bad_input"})

    def test_the_real_worker_answers_status_over_stdin_and_stdout(self):
        done = subprocess.run([sys.executable, str(DEVELOPER / "worker.py")], cwd=DEVELOPER,
                              input='{"op": "status"}\nnot json\n', capture_output=True,
                              encoding="utf-8", timeout=60)
        lines = [json.loads(line) for line in done.stdout.splitlines()]
        self.assertEqual(len(lines), 2, done.stderr)
        self.assertTrue(lines[0]["ok"])
        self.assertEqual(set(lines[0]), {"ok", "key", "love", "changed"})
        self.assertEqual(lines[1], {"ok": False, "error": "bad_input"})


if __name__ == "__main__":
    unittest.main()
