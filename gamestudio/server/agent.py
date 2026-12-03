"""The Ask-the-data agent for the product dashboard.

The agent itself is JavaScript, next to the dashboard's search and checker
(business/dashboard/src/rag/agent/cli.mjs). This server starts it with Node
once per question, sends the question as JSON and reads one JSON line back.
The Gemini key is read by that program from GEMINI_API_KEY or the repo's .env;
this server never reads or sends it.
"""

import json
import shutil
import subprocess
import threading
import time
from pathlib import Path

TIMEOUT = 90  # seconds for one question, all its steps included
SLOTS = 2  # questions answered at the same time
RECHECK = 30  # seconds before an unavailable agent is checked again


class AgentError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


class Agent:
    """command: the program to start (e.g. [node, cli.mjs]), or None when it can't be found."""

    def __init__(self, command, timeout=TIMEOUT, slots=SLOTS, now=time.monotonic, recheck=RECHECK):
        self.command = list(command) if command else None
        self.timeout = timeout
        self.slots = threading.BoundedSemaphore(slots)
        self.now = now
        self.recheck = recheck
        self._status = None
        self._checked = None
        self._lock = threading.Lock()

    @classmethod
    def for_repo(cls, repo):
        node = shutil.which("node")
        script = Path(repo) / "business" / "dashboard" / "src" / "rag" / "agent" / "cli.mjs"
        return cls([node, str(script)] if node and script.is_file() else None)

    def status(self):
        """{"agent": on or off, "model": name}. Off is checked again after a while, so adding a key needs no restart."""
        if self.command is None:
            return {"agent": False, "model": None}
        with self._lock:
            stale = self._status is None or (not self._status["agent"] and self.now() - self._checked >= self.recheck)
            if stale:
                self._status = self._check()
                self._checked = self.now()
            return dict(self._status)

    def _check(self):
        try:
            done = subprocess.run(self.command + ["--check"], capture_output=True, timeout=30, encoding="utf-8")
            info = json.loads(done.stdout.strip().splitlines()[-1])
            return {"agent": bool(info.get("available")), "model": info.get("model")}
        except (OSError, subprocess.SubprocessError, ValueError, IndexError, AttributeError):
            return {"agent": False, "model": None}

    def ask(self, payload):
        """The agent's reply for one question (a dict). Raises AgentError busy, timeout or agent_failed."""
        if self.command is None:
            raise AgentError("unavailable")
        if not self.slots.acquire(blocking=False):
            raise AgentError("busy")
        try:
            done = subprocess.run(self.command, input=json.dumps(payload), capture_output=True,
                                  timeout=self.timeout, encoding="utf-8")
        except subprocess.TimeoutExpired:
            raise AgentError("timeout") from None
        except OSError:
            raise AgentError("agent_failed") from None
        finally:
            self.slots.release()
        try:
            reply = json.loads(done.stdout.strip().splitlines()[-1])
        except (ValueError, IndexError):
            raise AgentError("agent_failed") from None
        if not isinstance(reply, dict):
            raise AgentError("agent_failed")
        return reply
