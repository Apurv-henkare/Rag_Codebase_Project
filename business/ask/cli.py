"""The Python half of Ask the data, for agent/cli.mjs: one JSON request per line in, one JSON reply per line out.

  {"op": "classify", "q": "...", "history": [{q, answer}]}  -> {"ok": true, "plan": {...}, "by": "gemini"|"rules", "calls": n}
  {"op": "sources", "cards": [{id, kind, title, ref, text}]} -> {"ok": true, "sources": [...]}   (sources.rows_for)

cli.mjs starts it once per question with business/.venv's Python and closes stdin when done.
Run it by hand from business/:  .venv/Scripts/python ask/cli.py   then type  {"op": "classify", "q": "hi"}
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))


def handle(request):
    if not isinstance(request, dict):
        return {"ok": False, "error": "bad_input"}
    op = request.get("op")
    if op == "classify":
        q = request.get("q")
        if not isinstance(q, str) or not q.strip():
            return {"ok": False, "error": "bad_input"}
        from plan import make_plan
        return {"ok": True, **make_plan(q, request.get("history"))}
    if op == "sources":
        cards = request.get("cards")
        if not isinstance(cards, list):
            return {"ok": False, "error": "bad_input"}
        from sources import rows_for
        return {"ok": True, "sources": [rows_for(c) for c in cards[:10] if isinstance(c, dict)]}
    return {"ok": False, "error": "bad_input"}


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    replies = sys.stdout
    sys.stdout = sys.stderr  # anything a library prints goes to the log, never into a reply
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            reply = handle(json.loads(line))
        except ValueError:
            reply = {"ok": False, "error": "bad_input"}
        except Exception as e:  # keep answering the next request
            reply = {"ok": False, "error": "failed", "detail": str(e)[:300]}
        replies.write(json.dumps(reply) + "\n")
        replies.flush()


if __name__ == "__main__":
    main()
