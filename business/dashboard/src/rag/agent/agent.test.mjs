// The agent loop, driven by a scripted stand-in for Gemini, over the real index and the real checker.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIndex, search } from "../search.js";
import { runAgent, TOOL_DECLARATIONS, MAX_TOOL_CALLS } from "./agent.js";

const index = buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8")));

// --- a scripted model: each step is a function of the request, returning the parts the model would send ---
const call = (name, args) => ({ functionCall: { name, args } });
function scripted(...steps) {
  const requests = [];
  const callModel = async (body) => {
    requests.push(structuredClone(body));
    const step = steps[Math.min(requests.length - 1, steps.length - 1)];
    return { content: { role: "model", parts: step(body) }, finishReason: "STOP", usage: { in: 100, out: 10 } };
  };
  return { callModel, requests };
}
// what the tools sent back in the last turn
const lastResults = (body) => body.contents.at(-1).parts.map((p) => p.functionResponse?.response);
const firstSentence = (text) => text.split(/(?<=\.)\s/)[0];

test("searches, then answers from the passages found, and the checker labels the answer", async () => {
  let cited;
  const { callModel, requests } = scripted(
    () => [call("search_data", { query: "Helix Jump complaints" })],
    (body) => {
      const [res] = lastResults(body);
      const p = res.passages.find((x) => /What players say about Helix Jump/.test(x.title));
      cited = p.id;
      return [call("answer", { answerable: true, claims: [{ text: firstSentence(p.text), sources: [p.id] }], gaps: [], followups: [] })];
    },
  );
  const out = await runAgent(index, "What do players complain about in Helix Jump?", { callModel });
  assert.equal(out.result.label, "verified");
  assert.equal(out.result.claims[0].sources[0], cited);
  assert.match(out.hits[Number(cited.slice(1)) - 1].chunk.title, /What players say about Helix Jump/);
  assert.deepEqual(out.steps.map((s) => s.query), ["What do players complain about in Helix Jump?", "Helix Jump complaints"]);
  assert.deepEqual(out.usage, { calls: 2, in: 200, out: 20 });

  const first = requests[0];
  assert.match(first.systemInstruction.parts[0].text, /Use ONLY passages your tools returned/);
  assert.match(first.contents[0].parts[0].text, /Question: What do players complain about in Helix Jump\?/);
  assert.deepEqual(first.tools[0].functionDeclarations.map((f) => f.name), ["search_data", "rank_games", "answer"]);
  assert.equal(first.toolConfig.functionCallingConfig.mode, "ANY");
});

test("searches again with other words, keeping each passage's id the same", async () => {
  const seen = [];
  const { callModel } = scripted(
    () => [call("search_data", { query: "money grab" })],
    (body) => { seen.push(lastResults(body)[0]); return [call("search_data", { query: "greedy money grab pay to win" })]; },
    (body) => { seen.push(lastResults(body)[0]); return [call("answer", { answerable: false, claims: [], gaps: [], followups: [] })]; },
  );
  const out = await runAgent(index, "Do players think these games are a money grab?", { callModel });
  assert.deepEqual(out.steps.map((s) => s.query), ["Do players think these games are a money grab?", "money grab", "greedy money grab pay to win"]);
  const byCard = new Map();
  for (const r of seen) for (const p of r.passages) {
    if (byCard.has(p.title)) assert.equal(byCard.get(p.title), p.id, `${p.title} kept its id`);
    byCard.set(p.title, p.id);
  }
  const ids = out.hits.map((h) => h.chunk.id);
  assert.equal(new Set(ids).size, ids.length, "each card is in the evidence once");
  assert.ok(out.hits.some((h) => h.chunk.id === "theme:greedy a money grab"), "the second search found the theme");
});

test("answers a 'which has the most' question with the table, and the checker accepts the row it cites", async () => {
  const { callModel } = scripted(
    () => [call("rank_games", { by: "ratings", store: "Google Play", limit: 3 })],
    (body) => {
      const [res] = lastResults(body);
      const top = res.rows[0];
      return [call("answer", { answerable: true, claims: [{ text: `${top.game} has ${top.value}.`, sources: [top.id] }], gaps: [], followups: [] })];
    },
  );
  const out = await runAgent(index, "Which Google Play ball game has the most ratings?", { callModel });
  assert.equal(out.result.label, "verified", JSON.stringify(out.result.removed));
  assert.equal(out.hits[Number(out.result.claims[0].sources[0].slice(1)) - 1].chunk.kind, "game");
  assert.deepEqual(out.steps[1], { tool: "rank_games", args: { by: "ratings", store: "Google Play", limit: 3 }, found: 3 });
});

test("a tool error goes back to the model instead of stopping the agent", async () => {
  let err;
  const { callModel } = scripted(
    () => [call("rank_games", { by: "vibes" })],
    (body) => { err = lastResults(body)[0].error; return [call("answer", { answerable: false, claims: [] })]; },
  );
  const out = await runAgent(index, "Which game has the best vibes?", { callModel });
  assert.match(err, /by must be one of/);
  assert.equal(out.result.label, "none");
});

test("an answer with nothing found behind it is No evidence, whatever the model says", async () => {
  const { callModel } = scripted(() => [call("answer", { answerable: true, claims: [{ text: "GTA V made $8 billion.", sources: ["S1"] }] })]);
  const out = await runAgent(index, "What is GTA V's revenue?", { callModel });
  assert.equal(out.enough, false, "the question's own search found nothing that covers it");
  assert.equal(out.result.label, "none");
});

test("the question itself is searched first, and the model gets those passages in its first message", async () => {
  let seed;
  const { callModel, requests } = scripted((body) => {
    const text = body.contents[0].parts[0].text;
    seed = JSON.parse(text.slice(text.indexOf("{")));
    const p = seed.passages.find((x) => x.kind === "catalogue");
    return [call("answer", { answerable: true, claims: [{ text: firstSentence(p.text), sources: [p.id] }] })];
  });
  const out = await runAgent(index, "Who made Super Monkey Ball?", { callModel });
  assert.equal(requests.length, 1, "enough was found, so one model call answers");
  assert.equal(seed.enough, true);
  assert.equal(seed.passages.length, 12, "as many passages as search-only uses");
  assert.equal(seed.passages[0].id, "S1");
  assert.deepEqual(out.steps, [{ tool: "search_data", query: "Who made Super Monkey Ball?", found: 12, enough: true }]);
  assert.equal(out.result.label, "verified");
});

test("a statement citing a passage that was never returned is removed", async () => {
  const { callModel } = scripted(
    () => [call("search_data", { query: "Zuma units sold" })],
    () => [call("answer", { answerable: true, claims: [{ text: "Zuma sold 99 million copies.", sources: ["S40"] }] })],
  );
  const out = await runAgent(index, "How many copies has Zuma sold?", { callModel });
  assert.equal(out.result.label, "none");
  assert.equal(out.result.removed.length, 1);
});

test("stops searching after the step limit and makes the model answer", async () => {
  const { callModel, requests } = scripted(
    () => [call("search_data", { query: "ball games" })],
  );
  const out = await runAgent(index, "Tell me everything about ball games", { callModel, maxSteps: 3 });
  assert.equal(requests.length, 3);
  assert.deepEqual(requests.at(-1).toolConfig.functionCallingConfig, { mode: "ANY", allowedFunctionNames: ["answer"] });
  assert.equal(out.result.label, "none", "no answer came, so nothing is shown");
  assert.equal(out.stopped, "step_limit");
});

test("at most MAX_TOOL_CALLS searches run, even when the model asks for more at once", async () => {
  const many = Array.from({ length: MAX_TOOL_CALLS + 3 }, (_, i) => call("search_data", { query: `helix jump ${i}` }));
  const { callModel } = scripted(() => many, () => [call("answer", { answerable: false, claims: [] })]);
  const out = await runAgent(index, "What about Helix Jump?", { callModel });
  assert.equal(out.steps.length, 1 + MAX_TOOL_CALLS, "the first search, then the model's");
});

test("the model's own turns are sent back unchanged (Gemini needs its thought signatures)", async () => {
  const { callModel, requests } = scripted(
    () => [{ ...call("search_data", { query: "Ballz" }), thoughtSignature: "sig-abc" }],
    () => [call("answer", { answerable: false, claims: [] })],
  );
  await runAgent(index, "What do reviewers say about Ballz?", { callModel });
  assert.equal(requests[1].contents[1].role, "model");
  assert.equal(requests[1].contents[1].parts[0].thoughtSignature, "sig-abc");
});

test("a follow-up's search carries over the game from the last question", async () => {
  const prevEntities = search(index, "Who developed Helix Jump?").entities;
  let titles;
  const { callModel } = scripted(
    () => [call("search_data", { query: "Which countries rate it the most?" })],
    (body) => { titles = lastResults(body)[0].passages.map((p) => p.title); return [call("answer", { answerable: false, claims: [] })]; },
  );
  await runAgent(index, "Which countries rate it the most?", { callModel, prevEntities, history: [{ q: "Who developed Helix Jump?", answer: "VOODOO." }] });
  assert.ok(titles.some((t) => /^Where Helix Jump is rated/.test(t)), titles.join(" | "));
});

test("earlier turns are given as context", async () => {
  const { callModel, requests } = scripted(() => [call("answer", { answerable: false, claims: [] })]);
  await runAgent(index, "Is it free?", { callModel, history: [{ q: "What do reviewers say about Ballz?", answer: "Players like it." }] });
  assert.match(requests[0].contents[0].parts[0].text, /Q: What do reviewers say about Ballz\?\nA: Players like it\./);
});

test("model errors reach the caller with their code", async () => {
  const callModel = async () => { throw Object.assign(new Error("busy"), { code: "rate_limited" }); };
  await assert.rejects(runAgent(index, "Anything?", { callModel }), { code: "rate_limited" });
});

test("tool declarations use only the schema types Gemini accepts", () => {
  const types = new Set();
  const walk = (s) => { if (!s || typeof s !== "object") return; if (s.type) types.add(s.type); for (const v of Object.values(s)) walk(v); };
  for (const f of TOOL_DECLARATIONS) walk(f.parameters);
  for (const t of types) assert.ok(["OBJECT", "STRING", "INTEGER", "NUMBER", "BOOLEAN", "ARRAY"].includes(t), t);
});

test("after an answer about a game the question didn't name, a follow-up's 'it' means that game", async () => {
  const { callModel } = scripted(
    () => [call("rank_games", { by: "ratings", store: "Google Play", limit: 3 })],
    (body) => { const top = lastResults(body)[0].rows[0]; return [call("answer", { answerable: true, claims: [{ text: `${top.game} has ${top.value}.`, sources: [top.id] }] })]; },
  );
  const out = await runAgent(index, "Which Google Play ball game has the most ratings?", { callModel });
  assert.ok(out.entities.includes("game:geometry dash lite"), out.entities.join(", "));
  assert.ok(out.entities.includes("store:google play"), "the question's own names stay");
  const next = search(index, "Which countries rate it the most?", { prevEntities: out.entities });
  assert.match(next.hits[0].chunk.title, /^Where Geometry Dash Lite is rated/);
});

test("a question that names its game keeps just that game for follow-ups", async () => {
  const { callModel } = scripted(
    () => [call("search_data", { query: "Helix Jump developer" })],
    (body) => { const p = lastResults(body)[0].passages.find((x) => x.kind === "game"); return [call("answer", { answerable: true, claims: [{ text: firstSentence(p.text), sources: [p.id] }] })]; },
  );
  const out = await runAgent(index, "Who developed Helix Jump?", { callModel });
  assert.deepEqual(out.entities.filter((e) => e.startsWith("game:")), ["game:helix jump"]);
});

test("when the first search finds too little, an answer without another search is sent back once", async () => {
  let pushback;
  const { callModel, requests } = scripted(
    () => [call("answer", { answerable: false, claims: [] })],
    (body) => { pushback = body.contents.at(-1).parts[0].functionResponse; return [call("search_data", { query: "average rating and popularity by has ads" })]; },
    (body) => {
      const p = lastResults(body)[0].passages.find((x) => x.title === "Average rating and popularity by has ads");
      return [call("answer", { answerable: true, claims: [{ text: firstSentence(p.text), sources: [p.id] }] })];
    },
  );
  const out = await runAgent(index, "Do games with ads get lower ratings?", { callModel });
  assert.equal(requests.length, 3);
  assert.equal(pushback.name, "answer");
  assert.match(pushback.response.error, /search again/i);
  assert.deepEqual(out.steps.map((s) => s.query), ["Do games with ads get lower ratings?", "average rating and popularity by has ads"]);
  assert.notEqual(out.result.label, "none", JSON.stringify(out.result));
});

test("an answer is sent back only once", async () => {
  const { callModel, requests } = scripted(() => [call("answer", { answerable: false, claims: [] })]);
  const out = await runAgent(index, "Who won the 2022 World Cup?", { callModel });
  assert.equal(requests.length, 2);
  assert.equal(out.result.label, "none");
});
