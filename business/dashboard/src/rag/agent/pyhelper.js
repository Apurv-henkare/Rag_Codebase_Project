// The Python half of Ask the data (business/ask/cli.py): the Pydantic question classifier and the source-row reader.
// Started once per question (or once per eval run) with business/.venv's Python; one JSON line per request and reply.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const BUSINESS = new URL("../../../../", import.meta.url);
export const SCRIPT = fileURLToPath(new URL("ask/cli.py", BUSINESS));
const TIMEOUT_MS = { classify: 40000, sources: 30000 };

/** business/.venv's Python, or null when it isn't there. */
export function findPython() {
  for (const rel of [".venv/Scripts/python.exe", ".venv/bin/python"]) {
    const path = fileURLToPath(new URL(rel, BUSINESS));
    if (existsSync(path)) return path;
  }
  return null;
}

export class HelperError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

/**
 * {classify(q, history), sources(cards), close()}; every call rejects with HelperError when the helper can't answer.
 * @param {{python?: string|null, script?: string, spawnImpl?: Function}} opts
 */
export function startHelper({ python = findPython(), script = SCRIPT, spawnImpl = spawn } = {}) {
  let child = null, dead = !python ? "unavailable" : null;
  const waiting = [];
  if (!dead) {
    try {
      child = spawnImpl(python, [script], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
        env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" } });
    } catch {
      dead = "unavailable";
    }
  }
  const fail = (code) => {
    dead = dead || code;
    while (waiting.length) { const w = waiting.shift(); clearTimeout(w.timer); w.reject(new HelperError(dead)); }
  };
  if (child) {
    child.on("error", () => fail("unavailable"));
    child.on("exit", () => fail("helper_stopped"));
    child.stderr.on("data", () => {}); // library warnings; never part of a reply
    child.stdin.on("error", () => fail("helper_stopped"));
    createInterface({ input: child.stdout }).on("line", (line) => {
      const w = waiting.shift();
      if (!w) return;
      clearTimeout(w.timer);
      try {
        const reply = JSON.parse(line);
        if (reply?.ok) w.resolve(reply);
        else w.reject(new HelperError(reply?.error || "helper_failed", reply?.detail));
      } catch {
        w.reject(new HelperError("helper_failed", "not JSON"));
      }
    });
  }
  const call = (request) => new Promise((resolve, reject) => {
    if (dead) return reject(new HelperError(dead));
    const timer = setTimeout(() => { fail("timeout"); child.kill(); }, TIMEOUT_MS[request.op] || 30000);
    waiting.push({ resolve, reject, timer });
    child.stdin.write(JSON.stringify(request) + "\n");
  });
  return {
    classify: (q, history = []) => call({ op: "classify", q, history }),
    sources: (cards) => call({ op: "sources", cards }),
    close() {
      if (child && !dead) { dead = "closed"; child.stdin.end(); }
    },
  };
}
