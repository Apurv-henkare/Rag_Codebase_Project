import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIndex } from "../search.js";
import { handle, cleanInput } from "./cli.mjs";

const index = buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8")));
const call = (name, args) => ({ content: { role: "model", parts: [{ functionCall: { name, args } }] }, usage: { in: 1, out: 1 } });

test("checks and trims what the server sends", () => {
  assert.equal(cleanInput({}).error, "question is empty");
  assert.equal(cleanInput({ q: "x".repeat(401) }).error, "question is longer than 400 characters");
  const ok = cleanInput({ q: "  Is it free? ", history: [{ q: "a", answer: "b" }, { q: "c" }, { q: "d", answer: "e" }, "junk"],
    prevEntities: ["game:ballz", "<script>", 7] }, index);
  assert.equal(ok.q, "Is it free?");
  assert.deepEqual(ok.history, [{ q: "c", answer: "" }, { q: "d", answer: "e" }], "the last two, as plain text");
  assert.deepEqual(ok.prevEntities, ["game:ballz"], "only names the index knows");
});

test("answers with the card ids in source order, so the page can show its own copies", async () => {
  const steps = [call("search_data", { query: "Zuma units sold" }), call("answer", { answerable: false, claims: [] })];
  let n = 0;
  const out = await handle({ q: "How many copies has Zuma sold?" }, { index, model: "m-test", callModel: async () => steps[n++] });
  assert.equal(out.ok, true);
  assert.equal(out.model, "m-test");
  assert.ok(out.ids.length > 0 && out.ids.every((id) => typeof id === "string"));
  assert.equal(out.result.label, "none");
  assert.deepEqual(out.steps.map((s) => s.query), ["How many copies has Zuma sold?", "Zuma units sold"]);
  assert.ok(!("hits" in out), "full passages are not sent back; the page has them");
});

test("a model error becomes a code the page can explain", async () => {
  const out = await handle({ q: "Anything?" }, { index, model: "m", callModel: async () => { throw Object.assign(new Error("slow down"), { code: "rate_limited" }); } });
  assert.deepEqual(out, { ok: false, error: "rate_limited" });
  const bad = await handle({ q: "" }, { index, model: "m", callModel: async () => ({}) });
  assert.deepEqual(bad, { ok: false, error: "bad_input", message: "question is empty" });
});
