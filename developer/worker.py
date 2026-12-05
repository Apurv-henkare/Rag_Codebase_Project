"""The developer side's RAG worker. The GameStudio server starts it once and keeps it running,
so torch, the embedding model and the indexes are loaded once, not for every question.

It reads one JSON request per line on stdin and writes one JSON reply per line on stdout:
  {"op": "status"}                  -> {"ok": true, "key": ..., "love": ..., "changed": [...]}
  {"op": "ask", "question": "..."}  -> {"ok": true, "message": {...}}   (what app.py used to show)
  {"op": "run", "id": "..."}        -> {"ok": true, "run": {...}, "fixed": ..., "fixed_run": ..., "calls": n}
Anything else the RAG prints goes to stderr, so it can never break a reply.

It only answers the GameStudio server, never a browser. Try it by hand from developer/:
  python worker.py     then type  {"op": "status"}  and press Enter.
"""

import json
import secrets
import sys
import time
from collections import OrderedDict

import config

KEEP_ANSWERS = 200     # answers whose code can still be run (the oldest are forgotten first)
MAX_QUESTION = 4000    # characters


def can_run(answer_type, content):
    """Only checked new code can be run: write_code answers that passed the Python checks (as in app.py)."""
    if answer_type != "write_code":
        return False
    if content in (config.NOT_RELIABLE, config.NOT_FOUND):
        return False
    return "```lua" in content


class Worker:
    """ask() and run() do what app.py's chat and Run button did; the page only draws the result."""

    def __init__(self, rag=None, sandbox=None, cache=None, changed_files=None):
        self._rag, self._sandbox, self._cache = rag, sandbox, cache
        self._changed_files = changed_files
        self.answers = OrderedDict()           # id -> what a later Run needs

    # The RAG modules load torch and the indexes, so they are imported on the first question,
    # not at start-up (status stays fast).
    def rag(self):
        if self._rag is None:
            import rag
            self._rag = rag
        return self._rag

    def cache(self):
        if self._cache is None:
            import cache
            self._cache = cache
        return self._cache

    def sandbox(self):
        if self._sandbox is None:
            import sandbox
            self._sandbox = sandbox
        return self._sandbox

    def status(self):
        if self._changed_files is None:
            from rebuild import changed_files
            self._changed_files = changed_files
        return {"ok": True, "key": bool(config.GEMINI_API_KEY), "love": config.LOVE_EXE.exists(),
                "changed": self._changed_files()}

    def ask(self, question):
        if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION:
            return {"ok": False, "error": "bad_input"}
        question = question.strip()
        calls_before = self.cache().API_CALLS["count"]
        start = time.time()
        try:
            result = self.rag().ask(question)
        except Exception as error:                     # app.py showed "Something went wrong: ..." too
            return {"ok": False, "error": "failed", "detail": str(error)[:300],
                    "calls": self.cache().API_CALLS["count"] - calls_before}
        seconds = time.time() - start
        answer_type = result["plan"].answer_type
        message = {
            "id": secrets.token_urlsafe(12),
            "content": result["answer"],
            "sources": result["sources"],
            "uses": result["uses"],
            "snippets": [{"label": label, "text": text, "language": language}
                         for label, text, language in result["snippets"]],
            "agent_steps": result.get("agent_steps", []),
            "problems": result.get("problems", []),
            "type": answer_type,
            "search_in": result["plan"].search_in,
            "calls": self.cache().API_CALLS["count"] - calls_before,
            "seconds": seconds,
            "can_run": can_run(answer_type, result["answer"]),
        }
        if message["can_run"]:
            self.answers[message["id"]] = {"content": result["answer"],
                                           "question": result.get("question", question),
                                           "chunks": result.get("chunks", [])}
            while len(self.answers) > KEEP_ANSWERS:
                self.answers.popitem(last=False)
        return {"ok": True, "message": message}

    def run(self, answer_id):
        """Run the new code in a copy of the game. If it crashes: send the error to Gemini once
        (self-repair), then run the fixed code. The same steps as app.py's click_run."""
        kept = self.answers.get(answer_id) if isinstance(answer_id, str) else None
        if kept is None:
            return {"ok": False, "error": "unknown_answer"}
        reply = {"ok": True, "run": self.sandbox().run_in_game(kept["content"]), "calls": 0}
        if reply["run"]["status"] != "crash":
            return reply
        calls_before = self.cache().API_CALLS["count"]
        fixed = self.rag().repair_answer(kept["question"], kept["chunks"], kept["content"],
                                         reply["run"]["output"])
        reply["calls"] = self.cache().API_CALLS["count"] - calls_before
        reply["fixed"] = fixed                         # "" = the fix failed the Python checks
        if fixed != "":
            reply["fixed_run"] = self.sandbox().run_in_game(fixed)
        return reply

    def handle(self, request):
        if not isinstance(request, dict):
            return {"ok": False, "error": "bad_input"}
        op = request.get("op")
        if op == "status":
            return self.status()
        if op == "ask":
            return self.ask(request.get("question"))
        if op == "run":
            return self.run(request.get("id"))
        return {"ok": False, "error": "bad_input"}


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    replies = sys.stdout
    sys.stdout = sys.stderr                           # the RAG's own prints go to the log
    worker = Worker()
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            request = json.loads(line)
        except ValueError:
            request = None
        try:
            reply = worker.handle(request)
        except Exception as error:                     # keep running for the next request
            reply = {"ok": False, "error": "failed", "detail": str(error)[:300]}
        replies.write(json.dumps(reply) + "\n")
        replies.flush()


if __name__ == "__main__":
    main()
