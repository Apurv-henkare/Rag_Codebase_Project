"""Stands in for developer/worker.py in the tests: one JSON request per line in, one reply per line out.

python fake_worker.py MODE
  ok       answers every request (questions "slow" and "die" sleep or stop the worker)
  garbage  answers with a line that isn't JSON
"""
import json
import os
import sys
import time

mode = sys.argv[1]
for line in sys.stdin:
    request = json.loads(line)
    if mode == "garbage":
        print("Traceback: something broke", flush=True)
        continue
    if request.get("question") == "slow":
        time.sleep(5)
    if request.get("question") == "die":
        sys.exit(1)
    if request["op"] == "status":
        reply = {"ok": True, "key": True, "love": False, "changed": ["game_project/src/Ball.lua"]}
    else:
        reply = {"ok": True, "echo": request, "pid": os.getpid()}
    print(json.dumps(reply), flush=True)
