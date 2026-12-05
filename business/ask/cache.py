"""A SQLite cache of Gemini replies, keyed on the model and the whole prompt (as developer/cache.py).

The same question costs no API call the second time, so evals can be run again for free.
ASK_NO_CACHE=1 turns it off.
"""

import hashlib
import os
import sqlite3
import threading
from pathlib import Path

DB = Path(__file__).resolve().parent / ".cache" / "llm_cache.sqlite"
_lock = threading.Lock()


def _db():
    DB.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DB)
    con.execute("CREATE TABLE IF NOT EXISTS replies (key TEXT PRIMARY KEY, reply TEXT)")
    return con


def cached_call(model, prompt, call):
    """(reply text, API calls made: 0 or 1). call() is only run when the reply isn't cached."""
    if os.environ.get("ASK_NO_CACHE") == "1":
        return call(), 1
    key = hashlib.sha256((model + "\n" + prompt).encode("utf-8")).hexdigest()
    with _lock:
        con = _db()
        try:
            row = con.execute("SELECT reply FROM replies WHERE key = ?", (key,)).fetchone()
        finally:
            con.close()
    if row:
        return row[0], 0
    reply = call()
    with _lock:
        con = _db()
        try:
            con.execute("INSERT OR REPLACE INTO replies VALUES (?, ?)", (key, reply))
            con.commit()
        finally:
            con.close()
    return reply, 1
