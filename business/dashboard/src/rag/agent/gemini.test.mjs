import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geminiClient, readSettings, DEFAULT_MODEL, ENV_FILES } from "./gemini.js";

const ok = (body) => ({ ok: true, status: 200, headers: new Map(), json: async () => body });
const fail = (status, message = "x", headers = new Map()) => ({ ok: false, status, headers, json: async () => ({ error: { message } }) });
const REPLY = { candidates: [{ content: { role: "model", parts: [{ text: "hi" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3 } };
const noSleep = async () => {};

test("posts the request to the model's generateContent endpoint with the key in a header", async () => {
  const calls = [];
  const call = geminiClient({ apiKey: "k-123", model: "m-1", sleep: noSleep, fetchImpl: async (url, init) => { calls.push({ url, init }); return ok(REPLY); } });
  const out = await call({ contents: [] });
  assert.equal(calls[0].url, "https://generativelanguage.googleapis.com/v1beta/models/m-1:generateContent");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["x-goog-api-key"], "k-123");
  assert.ok(!calls[0].url.includes("k-123"), "the key is never put in the URL");
  assert.deepEqual(JSON.parse(calls[0].init.body), { contents: [] });
  assert.deepEqual(out, { content: REPLY.candidates[0].content, finishReason: "STOP", usage: { in: 10, out: 3 } });
});

test("tries again after a busy or failing server, then gives up with a code", async () => {
  let n = 0;
  const flaky = geminiClient({ apiKey: "k", sleep: noSleep, fetchImpl: async () => (++n < 3 ? fail(503) : ok(REPLY)) });
  assert.equal((await flaky({})).finishReason, "STOP");
  assert.equal(n, 3);
  const busy = geminiClient({ apiKey: "k", sleep: noSleep, retries: 2, fetchImpl: async () => fail(429) });
  await assert.rejects(busy({}), { code: "rate_limited" });
});

test("does not retry a bad request or a bad key", async () => {
  let n = 0;
  const bad = geminiClient({ apiKey: "k", sleep: noSleep, fetchImpl: async () => { n++; return fail(400, "Invalid JSON payload"); } });
  await assert.rejects(bad({}), (e) => e.code === "bad_request" && /Invalid JSON payload/.test(e.message));
  assert.equal(n, 1);
  const key = geminiClient({ apiKey: "k", sleep: noSleep, fetchImpl: async () => fail(403) });
  await assert.rejects(key({}), { code: "bad_key" });
});

test("a blocked or empty reply, a timeout and a missing key each have their own code", async () => {
  const blocked = geminiClient({ apiKey: "k", sleep: noSleep, fetchImpl: async () => ok({ promptFeedback: { blockReason: "SAFETY" } }) });
  await assert.rejects(blocked({}), { code: "blocked" });
  const slow = geminiClient({ apiKey: "k", sleep: noSleep, retries: 0, timeoutMs: 20,
    fetchImpl: (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))) });
  await assert.rejects(slow({}), { code: "timeout" });
  await assert.rejects(geminiClient({ apiKey: "" })({}), { code: "no_key" });
});

test("a caller can stop a request", async () => {
  const ctl = new AbortController();
  const call = geminiClient({ apiKey: "k", sleep: noSleep, retries: 0,
    fetchImpl: (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))) });
  const p = call({}, { signal: ctl.signal });
  ctl.abort();
  await assert.rejects(p, { code: "cancelled" });
});

test("settings come from the environment first, then from the repo's .env file", () => {
  const dir = mkdtempSync(join(tmpdir(), "gem-"));
  const file = join(dir, ".env");
  writeFileSync(file, '# comment\nOTHER=1\nGEMINI_API_KEY="from-file"\nGEMINI_MODEL=m-file\n');
  assert.deepEqual(readSettings({ env: {}, files: [file] }), { apiKey: "from-file", model: "m-file" });
  assert.deepEqual(readSettings({ env: { GEMINI_API_KEY: "from-env" }, files: [file] }), { apiKey: "from-env", model: "m-file" });
  assert.deepEqual(readSettings({ env: {}, files: [join(dir, "missing.env")] }), { apiKey: null, model: DEFAULT_MODEL });
});

test("the repo's .env comes first, then business/.env", () => {
  const dir = mkdtempSync(join(tmpdir(), "gem-"));
  const root = join(dir, "root.env"), business = join(dir, "business.env");
  writeFileSync(business, "GEMINI_API_KEY=from-business\n");
  assert.equal(readSettings({ env: {}, files: [join(dir, "none.env"), business] }).apiKey, "from-business");
  writeFileSync(root, "GEMINI_API_KEY=from-root\n");
  assert.equal(readSettings({ env: {}, files: [root, business] }).apiKey, "from-root");
  assert.deepEqual(ENV_FILES.map((f) => f.replaceAll("\\", "/").split("/").slice(-2).join("/")), ["Rag_Codebase_Project/.env", "business/.env"]);
});
