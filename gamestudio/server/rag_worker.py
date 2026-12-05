"""The developer space's code assistant: the Inflate RAG in developer/.

The RAG is Python with big packages (torch, LangChain, FAISS), so it runs in its own
process, developer/worker.py, with developer/.venv's Python when that exists. It is started
on the first developer request and kept running, so the index is loaded once. This server
sends it one JSON line per request and reads one JSON line back, one request at a time:
the RAG and the game window it opens are built for one person at a time.
"""

import json
import os
import queue
import subprocess
import sys
import threading
from pathlib import Path

STATUS_TIMEOUT = 60  # seconds: the first status starts the worker
ASK_TIMEOUT = 300  # planner, agent steps, answer and one retry, each Gemini call up to 60 s
RUN_TIMEOUT = 600  # the game (up to 120 s), one repair, the fixed game (up to 120 s)


class WorkerError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def python_for(developer):
    """developer/.venv's Python if it exists, else the one running this server."""
    for candidate in (developer / ".venv" / "Scripts" / "python.exe", developer / ".venv" / "bin" / "python"):
        if candidate.is_file():
            return str(candidate)
    return sys.executable


class RagWorker:
    """command: the program to start (e.g. [python, worker.py]), or None when developer/ has no worker."""

    def __init__(self, command, cwd=None, status_timeout=STATUS_TIMEOUT, ask_timeout=ASK_TIMEOUT,
                 run_timeout=RUN_TIMEOUT):
        self.command = list(command) if command else None
        self.cwd = cwd
        self.timeouts = {"status": status_timeout, "ask": ask_timeout, "run": run_timeout}
        self.proc = None
        self.replies = None
        self.lock = threading.Lock()
        self.last_status = None

    @classmethod
    def for_repo(cls, repo):
        developer = Path(repo) / "developer"
        script = developer / "worker.py"
        if not script.is_file():
            return cls(None)
        return cls([python_for(developer), str(script)], cwd=str(developer))

    # ----- the worker process -----
    def _start(self):
        env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
        no_console = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            self.proc = subprocess.Popen(self.command, cwd=self.cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         text=True, encoding="utf-8", errors="replace", env=env,
                                         creationflags=no_console)
        except OSError:
            self.proc = None
            raise WorkerError("unavailable") from None
        replies = queue.Queue()

        def pump(stream):
            try:
                for line in stream:
                    replies.put(line)
            except (OSError, ValueError):  # the pipe was closed by stop()
                pass
            replies.put(None)  # the worker stopped

        threading.Thread(target=pump, args=(self.proc.stdout,), daemon=True).start()
        self.replies = replies

    def stop(self):
        proc, self.proc = self.proc, None
        if proc is None:
            return
        if proc.poll() is None:
            proc.kill()
        proc.wait()
        for pipe in (proc.stdin, proc.stdout):
            try:
                pipe.close()
            except OSError:
                pass

    def _call(self, request):
        if self.command is None:
            raise WorkerError("unavailable")
        if not self.lock.acquire(blocking=False):
            raise WorkerError("busy")
        try:
            if self.proc is None or self.proc.poll() is not None:
                self._start()
            try:
                self.proc.stdin.write(json.dumps(request) + "\n")
                self.proc.stdin.flush()
            except OSError:
                self.stop()
                raise WorkerError("worker_failed") from None
            try:
                line = self.replies.get(timeout=self.timeouts[request["op"]])
            except queue.Empty:
                self.stop()  # a stuck worker is replaced on the next request
                raise WorkerError("timeout") from None
            try:
                reply = json.loads(line) if line is not None else None
            except ValueError:
                reply = None
            if not isinstance(reply, dict):
                self.stop()
                raise WorkerError("worker_failed")
            return reply
        finally:
            self.lock.release()

    # ----- what the server asks for -----
    def status(self):
        """{"worker": on or off, "key", "love", "changed"}. While a question is being answered, the last status."""
        if self.command is None:
            return {"worker": False, "error": "unavailable"}
        try:
            reply = self._call({"op": "status"})
        except WorkerError as e:
            if e.code == "busy" and self.last_status:
                return dict(self.last_status, busy=True)
            return {"worker": False, "error": e.code}
        if not reply.get("ok"):
            return {"worker": False, "error": reply.get("error", "worker_failed")}
        self.last_status = {"worker": True, "key": bool(reply.get("key")), "love": bool(reply.get("love")),
                            "changed": [str(name) for name in reply.get("changed", [])]}
        return dict(self.last_status)

    def ask(self, question):
        return self._call({"op": "ask", "question": question})

    def run(self, answer_id):
        return self._call({"op": "run", "id": answer_id})
