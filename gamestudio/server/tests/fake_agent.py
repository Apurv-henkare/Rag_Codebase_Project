"""Stands in for business/dashboard/src/rag/agent/cli.mjs in the tests: python fake_agent.py MODE [--check]."""
import json
import sys
import time

mode = sys.argv[1]
if "--check" in sys.argv:
    print(json.dumps({"available": mode != "nokey", "model": "m-fake"}))
    sys.exit(0)
payload = json.loads(sys.stdin.read())
if mode == "garbage":
    print("Traceback: something broke")
elif mode == "sleep":
    time.sleep(5)
else:
    print(json.dumps({"ok": True, "echo": payload, "ids": ["theme:too many ads"]}))
