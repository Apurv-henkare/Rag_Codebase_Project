// The question pipeline (ask.js) with stand-ins for the Python helper and Gemini, over the real index;
// hybrid search over the real vectors (dense.js) when vectors/ exists; and the Python helper client (pyhelper.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { attachVectors, buildIndex, denseRank, search } from "../search.js";
import { loadVectors, quantize, idsHash } from "../dense.js";
import { askQuestion, SHOW_N } from "./ask.js";
import { cleanInput } from "./cli.mjs";
import { startHelper } from "./pyhelper.js";

const index = buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8")));

function fakeHelper(planType, extra = {}) {
  const asked = [];
  return {
    asked,
    classify: async (q, history) => { asked.push({ op: "classify", q, history }); return { ok: true, plan: { question_type: planType, about_previous_answer: false, search_for: "", reason: "r", ...extra }, by: "gemini", calls: 1 }; },
    sources: async (cards) => { asked.push({ op: "sources", ids: cards.map((c) => c.id) }); return { ok: true, sources: cards.map((c) => ({ id: c.id, file: "data/x.csv", rows: [{ row: 1, values: {} }], total: 1 })) }; },
  };
}
const noModel = async () => { throw new Error("Gemini must not be called"); };
const answering = () => {
  let calls = 0;
  const callModel = async () => {
    calls++;
    return { content: { role: "model", parts: [{ functionCall: { name: "answer", args: { answerable: false, claims: [] } } }] }, usage: { in: 1, out: 1 } };
  };
  return { callModel, count: () => calls };
};

test("show_sources: searches what to show and returns the rows of the top cards, without calling Gemini", async () => {
  const helper = fakeHelper("show_sources", { search_for: "Helix Jump App Store rating" });
  const out = await askQuestion(index, { q: "Show me the rows behind Helix Jump's rating" }, { callModel: noModel, helper });
  assert.equal(out.type, "show_sources");
  assert.equal(out.sources.length, SHOW_N);
  assert.deepEqual(out.sources.map((s) => s.id), out.hits.map((h) => h.chunk.id));
  assert.ok(out.hits.some((h) => /^Helix Jump/.test(h.chunk.title)));
  assert.equal(out.steps[0].query, "Helix Jump App Store rating");
  assert.equal(out.usage.calls, 1); // the classification only
});

test("show_sources about the previous answer shows that answer's cards", async () => {
  const helper = fakeHelper("show_sources", { about_previous_answer: true });
  const out = await askQuestion(index, { q: "Where does that come from?", prevIds: ["model:sentiment"] }, { callModel: noModel, helper });
  assert.deepEqual(out.hits.map((h) => h.chunk.id), ["model:sentiment"]);
  assert.equal(out.steps[0].tool, "previous_answer");
});

test("show_sources with nothing matching shows nothing and says why", async () => {
  const helper = fakeHelper("show_sources", { search_for: "the capital of France" });
  const out = await askQuestion(index, { q: "Show me the data on the capital of France" }, { callModel: noModel, helper });
  assert.equal(out.sources.length, 0);
  assert.match(out.why, /Nothing in the data matches/);
  assert.ok(!helper.asked.some((a) => a.op === "sources"));
});

test("out_of_scope is refused without the agent when the search finds nothing", async () => {
  const out = await askQuestion(index, { q: "Write me a poem about the sea" }, { callModel: noModel, helper: fakeHelper("out_of_scope") });
  assert.equal(out.type, "out_of_scope");
  assert.equal(out.result.label, "none");
});

test("out_of_scope still goes to the agent when the search says the data covers the question", async () => {
  const m = answering();
  const out = await askQuestion(index, { q: "What do players complain about in Helix Jump?" }, { callModel: m.callModel, helper: fakeHelper("out_of_scope") });
  assert.equal(out.type, "answer");
  assert.equal(m.count(), 1);
});

test("answer runs the agent; without the helper every question is an answer", async () => {
  const m = answering();
  const out = await askQuestion(index, { q: "How many ratings does Ballz have?" }, { callModel: m.callModel });
  assert.equal(out.type, "answer");
  assert.equal(out.plan.by, "unavailable");
  const failing = { classify: async () => { throw Object.assign(new Error("x"), { code: "timeout" }); } };
  const out2 = await askQuestion(index, { q: "How many ratings does Ballz have?" }, { callModel: m.callModel, helper: failing });
  assert.equal(out2.type, "answer");
  assert.equal(out2.plan.error, "timeout");
});

// ---------- the second try with BM25 ----------
// a model that answers with one statement about the first passage it was given: backed when that passage says it
function onePassageAnswer(textFor) {
  let calls = 0;
  const callModel = async (body) => {
    calls++;
    const first = JSON.stringify(body.contents[0]);
    return { content: { role: "model", parts: [{ functionCall: { name: "answer", args: { answerable: true, claims: [{ text: textFor(first, calls), sources: ["S1"] }] } } }] }, usage: { in: 1, out: 1 } };
  };
  return { callModel, count: () => calls };
}
const realVectors = loadVectors(index);
const hybridIndex = realVectors.error ? null : attachVectors(buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8"))), realVectors);
const someVec = realVectors.error ? null : async () => Float32Array.from({ length: realVectors.dim }, (_, j) => realVectors.q[j] * realVectors.scales[0]);
const skipNoVectors = { skip: realVectors.error ? "no vectors (npm run embed)" : false };

test("a verified hybrid answer is not written again", skipNoVectors, async () => {
  const m = onePassageAnswer(() => "Players complain about Helix Jump.");
  const out = await askQuestion(hybridIndex, { q: "What do players complain about in Helix Jump?" }, { callModel: m.callModel, embed: someVec });
  assert.equal(out.search, "hybrid");
  assert.equal(out.result.label, "verified");
  assert.deepEqual(out.tries, []);
  assert.equal(m.count(), 1);
});

test("an unverified hybrid answer is written again from BM25, and the better-checked one is kept", skipNoVectors, async () => {
  // first call: a statement no passage backs (removed -> none); second call (BM25): a backed one
  const m = onePassageAnswer((_, n) => (n === 1 ? "Zebras dance quietly under purple moons." : "Players complain about Helix Jump."));
  const out = await askQuestion(hybridIndex, { q: "What do players complain about in Helix Jump?" }, { callModel: m.callModel, embed: someVec });
  assert.equal(m.count(), 2);
  assert.equal(out.search, "bm25");
  assert.equal(out.result.label, "verified");
  assert.deepEqual(out.tries.map((t) => `${t.search}:${t.label}`), ["hybrid:none", "bm25:verified"]);
  assert.equal(out.usage.calls, 2);
  assert.equal(out.steps.at(-1).tool, "second_try");
});

test("a tie keeps the hybrid answer; secondTry false answers once", skipNoVectors, async () => {
  const m = onePassageAnswer(() => "Zebras dance quietly under purple moons.");
  const out = await askQuestion(hybridIndex, { q: "What do players complain about in Helix Jump?" }, { callModel: m.callModel, embed: someVec });
  assert.equal(out.search, "hybrid");
  assert.equal(m.count(), 2);
  const once = onePassageAnswer(() => "Zebras dance quietly under purple moons.");
  const out2 = await askQuestion(hybridIndex, { q: "What do players complain about in Helix Jump?" }, { callModel: once.callModel, embed: someVec, secondTry: false });
  assert.equal(once.count(), 1);
  assert.deepEqual(out2.tries, []);
});

test("cleanInput keeps only card ids the index has", () => {
  const clean = cleanInput({ q: "Source?", prevIds: ["model:sentiment", "nope", 5, "model:sentiment"] }, index);
  assert.deepEqual(clean.prevIds, ["model:sentiment"]);
});

// ---------- dense search ----------
test("quantized vectors keep cosine similarity within 0.01", () => {
  const vs = [Float32Array.from([0.6, 0.8, 0]), Float32Array.from([0, 0.6, 0.8])];
  const { q, scales } = quantize(vs);
  const vectors = { q, scales, dim: 3, count: 2 };
  const top = denseRank(vectors, Float32Array.from([0.6, 0.8, 0]), 2);
  assert.equal(top[0].i, 0);
  assert.ok(Math.abs(top[0].cos - 1) < 0.01);
  assert.ok(Math.abs(top[1].cos - 0.48) < 0.01);
});

test("vectors built for another index are refused", () => {
  assert.notEqual(idsHash(index.chunks.slice(1)), idsHash(index.chunks));
  assert.equal(loadVectors(index, "no-such-vectors").error, "missing");
});

const real = loadVectors(index);
test("hybrid search over the real vectors: the named game stays first, and without vectors it is BM25", { skip: real.error ? "no vectors (npm run embed)" : false }, () => {
  const idx = attachVectors(buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8"))), real);
  // a question vector that points at the Ballz review-themes card: dense likes it, BM25 likes the named game
  const target = idx.chunks.findIndex((c) => c.id === "game_themes:App Store:1139609950");
  const qvec = Float32Array.from({ length: real.dim }, (_, j) => real.q[target * real.dim + j] * real.scales[target]);
  const r = search(idx, "What do players complain about in Helix Jump?", { qvec });
  assert.equal(r.mode, "hybrid");
  assert.match(r.hits[0].chunk.title, /Helix Jump/);
  assert.equal(search(idx, "What do players complain about in Helix Jump?").mode, "bm25");
  const follow = search(idx, "and who made it?", { qvec, prevEntities: r.entities });
  assert.equal(follow.mode, "bm25"); // a follow-up's own words don't name its subject
});

// ---------- the helper client ----------
function fakeSpawn(reply) {
  return () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    child.stdin.on("data", (buf) => { for (const line of String(buf).split("\n").filter(Boolean)) child.stdout.write(reply(JSON.parse(line)) + "\n"); });
    return child;
  };
}

test("the helper client sends one line per request and reads one line back", async () => {
  const h = startHelper({ python: "py", spawnImpl: fakeSpawn((r) => JSON.stringify({ ok: true, echo: r.op })) });
  assert.equal((await h.classify("q")).echo, "classify");
  assert.equal((await h.sources([])).echo, "sources");
  h.close();
});

test("helper errors become HelperError codes", async () => {
  const none = startHelper({ python: null });
  await assert.rejects(none.classify("q"), { code: "unavailable" });
  const bad = startHelper({ python: "py", spawnImpl: fakeSpawn(() => "Traceback") });
  await assert.rejects(bad.classify("q"), { code: "helper_failed" });
  const refused = startHelper({ python: "py", spawnImpl: fakeSpawn(() => JSON.stringify({ ok: false, error: "bad_input" })) });
  await assert.rejects(refused.classify(""), { code: "bad_input" });
});
