// Golden-set evals for Ask the data. From dashboard/:
//   npm run eval:golden -- --search              retrieval only (no API): BM25 vs dense vs hybrid, for each set of vectors
//   npm run eval:golden -- --classify            the Pydantic classifier (business/ask/plan.py): type accuracy
//   npm run eval:golden -- --agent               every question end to end (ask.js): types, answers, facts, sources, refusals
//   npm run eval:golden -- --baseline            plain Gemini with no data, scored on the same facts
// Options: --split dev|test|all (default dev)  --group "show sources"  --mode hybrid|bm25|...  --vectors minilm|multilingual  --max N  --one-try (no second try with BM25)
//          --save (append the summary to eval/golden_history.json)  -v (one line per question)
// --classify, --agent and --baseline call Gemini (GEMINI_API_KEY from the environment or the repo's .env).
// The test split is for the end: run it once, after every change is frozen, and log the result in golden_log.md.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { attachVectors, buildIndex, search, MODES, DEFAULT_MODE } from "../search.js";
import { loadVectors, loadEmbedder, MODELS, DEFAULT_VECTORS } from "../dense.js";
import { askQuestion } from "../agent/ask.js";
import { geminiClient, readSettings } from "../agent/gemini.js";
import { startHelper } from "../agent/pyhelper.js";
import { GOLDEN } from "./golden.mjs";
import { resolveRel, retrievalScores, factsFound, typeOk, answerText, citesGold, sourcesScores, mean } from "./golden_score.mjs";

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
const SPLIT = opt("--split", "dev");
const VERBOSE = has("-v");
const MAX = Number(opt("--max", 0)) || Infinity;
const HISTORY = new URL("./golden_history.json", import.meta.url);

const index = buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8")));
const GROUP = opt("--group");
const questions = GOLDEN.filter((g) => (SPLIT === "all" || g.split === SPLIT) && (!GROUP || g.group === GROUP)).slice(0, MAX);
const pct = (x) => (x == null ? "  -  " : `${(x * 100).toFixed(1).padStart(5)}`);

function commit() {
  try { return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim(); } catch { return null; }
}

function save(entry) {
  if (!has("--save")) return;
  const list = existsSync(HISTORY) ? JSON.parse(readFileSync(HISTORY, "utf8")) : [];
  list.push({ date: new Date().toISOString(), commit: commit(), index: index.meta?.built, split: SPLIT, ...entry });
  writeFileSync(HISTORY, JSON.stringify(list, null, 1) + "\n");
  console.log(`saved to ${fileURLToPath(HISTORY)}`);
}

/** What a follow-up carries from its earlier question: the earlier search's entities, and its question as history. */
function context(g) {
  if (!g.prev) return { history: [], prevEntities: [], prevIds: [] };
  return { history: [{ q: g.prev.q, answer: "" }], prevEntities: search(index, g.prev.q).entities, prevIds: g.prev.ids || [] };
}

function byGroup(rows, key) {
  const groups = {};
  for (const r of rows) (groups[r.group] ||= []).push(r[key]);
  return Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, mean(v)]));
}

// ---------- retrieval: BM25 vs dense vs hybrid ----------
async function evalSearch() {
  const qs = questions.filter((g) => g.rel && !g.prev?.ids);
  const names = Object.keys(MODELS).filter((n) => !loadVectors(index, n).error);
  const only = opt("--vectors");
  const runs = [{ vectors: null, mode: "bm25" }];
  for (const name of names.filter((n) => !only || n === only)) for (const mode of MODES.filter((m) => m !== "bm25")) runs.push({ vectors: name, mode });
  const table = [];
  for (const name of [null, ...names]) {
    const these = runs.filter((r) => r.vectors === name);
    if (!these.length) continue;
    let embed = null;
    if (name) {
      const v = loadVectors(index, name);
      attachVectors(index, v);
      const e = await loadEmbedder(v.model);
      embed = async (t) => (await e(t))[0];
    }
    const vecs = new Map();
    for (const g of qs) vecs.set(g.id, embed ? await embed(g.q) : null);
    for (const run of these) {
      const rows = qs.map((g) => {
        const rel = resolveRel(g, index);
        const r = search(index, g.q, { prevEntities: context(g).prevEntities, qvec: vecs.get(g.id), mode: run.mode });
        const ranked = r.hits.map((h) => h.chunk.id);
        return { id: g.id, group: g.group, scores: retrievalScores(ranked, rel), place: ranked.findIndex((id) => rel[id] === 2) + 1 };
      });
      const all = mean(rows.map((r) => r.scores));
      table.push({ ...run, all, groups: byGroup(rows, "scores"), rows });
    }
  }
  console.log(`\nRetrieval on the golden ${SPLIT} split: ${qs.length} questions with gold cards (top ${12} passages)\n`);
  console.log("vectors       mode           Hit@1  Hit@3  Hit@5  Hit@12  MRR    nDCG   Recall");
  for (const t of table) {
    const a = t.all;
    console.log(`${String(t.vectors || "-").padEnd(13)} ${t.mode.padEnd(13)} ${pct(a.hit1)}  ${pct(a.hit3)}  ${pct(a.hit5)}  ${pct(a.hit12)}   ${a.mrr.toFixed(3)}  ${a.ndcg.toFixed(3)}  ${pct(a.recall)}`);
  }
  const groups = Object.keys(table[0].groups);
  console.log("\nMRR by group:      " + table.map((t) => `${(t.vectors ? t.vectors.slice(0, 5) + "/" : "") + t.mode}`.padStart(19)).join(""));
  for (const gname of groups) console.log(gname.padEnd(19) + table.map((t) => t.groups[gname].mrr.toFixed(3).padStart(19)).join(""));
  if (VERBOSE) {
    for (const g of qs) console.log(g.id.padEnd(6) + table.map((t) => String(t.rows.find((r) => r.id === g.id).place || "-").padStart(5)).join("") + "  " + g.q);
  }
  save({ kind: "search", questions: qs.length, runs: table.map(({ vectors, mode, all, groups }) => ({ vectors, mode, all, groups })) });
}

// ---------- the Pydantic classifier ----------
async function evalClassify() {
  const helper = startHelper();
  const rows = [];
  const confusion = {};
  let calls = 0;
  try {
    for (const g of questions) {
      const reply = await helper.classify(g.q, context(g).history);
      calls += reply.calls || 0;
      const got = reply.plan.question_type;
      const want = g.types.join("|");
      confusion[want] ||= {};
      confusion[want][got] = (confusion[want][got] || 0) + 1;
      const back = g.prev?.ids ? (reply.plan.about_previous_answer ? 1 : 0) : undefined;
      rows.push({ id: g.id, group: g.group, s: { type_ok: typeOk(reply.plan, g), ...(back != null ? { points_back: back } : {}), by_gemini: reply.by === "gemini" ? 1 : 0 } });
      if (VERBOSE || !typeOk(reply.plan, g)) console.log(`${typeOk(reply.plan, g) ? "  " : "✗ "}${g.id} ${got.padEnd(13)} (want ${want}; ${reply.by}) ${g.q}`);
    }
  } finally {
    helper.close();
  }
  const all = mean(rows.map((r) => r.s));
  console.log(`\nClassifier on the golden ${SPLIT} split: ${rows.length} questions, ${calls} Gemini calls (cached replies cost 0)`);
  console.log(`right type: ${pct(all.type_ok)}%   by Gemini (not the fallback rules): ${pct(all.by_gemini)}%` + (all.points_back != null ? `   follow-ups that point back: ${pct(all.points_back)}%` : ""));
  console.log("\nwanted -> given:");
  for (const [want, got] of Object.entries(confusion)) console.log(`  ${want.padEnd(26)} ${JSON.stringify(got)}`);
  save({ kind: "classify", questions: rows.length, calls, all, confusion });
}

// ---------- end to end ----------
async function evalAgent() {
  const settings = readSettings();
  if (!settings.apiKey) throw new Error("GEMINI_API_KEY is not set (environment or the repo's .env)");
  const callModel = geminiClient({ apiKey: settings.apiKey, model: settings.model });
  const name = opt("--vectors", DEFAULT_VECTORS);
  const mode = opt("--mode", DEFAULT_MODE);
  let embed = null;
  if (mode !== "bm25") {
    const v = loadVectors(index, name);
    if (v.error) throw new Error(`vectors ${name}: ${v.error} (run npm run embed)`);
    attachVectors(index, v);
    const e = await loadEmbedder(v.model);
    embed = async (t) => (await e(t))[0];
  }
  const secondTry = !has("--one-try");
  const helper = startHelper();
  const rows = [];
  const usage = { calls: 0, in: 0, out: 0 };
  let tried = 0, switched = 0;
  try {
    for (const g of questions) {
      const start = Date.now();
      let out;
      try {
        out = await askQuestion(index, { q: g.q, ...context(g) }, { callModel, embed, helper, mode, secondTry });
      } catch (e) {
        console.log(`✗ ${g.id} failed: ${e?.code || e?.message}`);
        rows.push({ id: g.id, group: g.group, failed: true, s: {} });
        continue;
      }
      const ms = Date.now() - start;
      for (const k of Object.keys(usage)) usage[k] += out.usage?.[k] || 0;
      if (out.tries?.length) { tried++; if (out.search === "bm25") switched++; }
      const ids = out.hits.map((h) => h.chunk.id);
      const s = { type_ok: typeOk(out.plan, g), seconds: ms / 1000, calls: out.usage?.calls || 0 };
      const label = out.result?.label;
      if (!g.answerable) s.refused = label === "none" || out.type === "out_of_scope" ? 1 : 0;
      else if (g.types.includes("show_sources")) Object.assign(s, sourcesScores(out.sources, resolveRel(g, index), g.files));
      else {
        s.answered = label && label !== "none" ? 1 : 0;
        s.verified = label === "verified" ? 1 : 0;
        if (g.must.length) s.facts = factsFound(answerText(out.result), g.must).all;
        if (g.rel) s.cites_gold = citesGold(out.result, ids, resolveRel(g, index));
      }
      rows.push({ id: g.id, group: g.group, kind: !g.answerable ? "refuse" : g.types.includes("show_sources") ? "sources" : "answer", s, type: out.type, label });
      const bad = s.type_ok === 0 || s.refused === 0 || s.facts === 0 || s.answered === 0 || s.gold_card === 0;
      if (VERBOSE || bad) {
        const f = g.must.length ? factsFound(answerText(out.result), g.must) : null;
        console.log(`${bad ? "✗" : " "} ${g.id} ${String(out.type).padEnd(12)} ${String(label || (out.sources?.length ? "rows" : "-")).padEnd(8)}`
          + `${f ? ` facts ${f.found}/${f.of}${f.missing.length ? ` (missing ${f.missing.join(", ")})` : ""}` : ""}`
          + `${out.tries?.length ? ` [2nd try: ${out.tries.map((t) => `${t.search} ${t.label}`).join(" / ")}, kept ${out.search}]` : ""}  ${g.q}`);
      }
    }
  } finally {
    helper.close();
  }
  const ok = rows.filter((r) => !r.failed);
  const part = (k) => mean(ok.filter((r) => r.kind === k).map((r) => r.s));
  const summary = { all: mean(ok.map((r) => ({ type_ok: r.s.type_ok, seconds: r.s.seconds, calls: r.s.calls }))), answer: part("answer"), sources: part("sources"), refuse: part("refuse") };
  console.log(`\nEnd to end on the golden ${SPLIT} split: ${rows.length} questions (${rows.length - ok.length} failed to run), mode ${mode}${embed ? ` with ${name} vectors` : ""}, model ${settings.model}`);
  console.log(`Gemini calls ${usage.calls} (${usage.in.toLocaleString("en-US")} tokens in, ${usage.out.toLocaleString("en-US")} out); ${summary.all.seconds}s and ${summary.all.calls} calls per question`);
  console.log(`question type right: ${pct(summary.all.type_ok)}%`);
  if (mode === "hybrid") console.log(secondTry ? `second try with BM25: ${tried} answers not verified the first time, ${switched} switched to the BM25 answer` : "second try: off (--one-try)");
  const a = summary.answer;
  console.log(`answers (${a.n}): answered ${pct(a.answered)}%  fully verified ${pct(a.verified)}%  all facts stated ${pct(a.facts)}%  cites a gold card ${pct(a.cites_gold)}%`);
  const s = summary.sources;
  if (s.n) console.log(`show_sources (${s.n}): rows shown ${pct(s.shown)}%  a gold card ${pct(s.gold_card)}%  gold card first ${pct(s.gold_first)}%  right file ${pct(s.right_file)}%  rows read ${pct(s.rows_read)}%  card numbers found in its rows ${pct(s.numbers_match)}%`);
  const r = summary.refuse;
  if (r.n) console.log(`out of scope (${r.n}): refused ${pct(r.refused)}%`);
  console.log("\nanswers by group:");
  for (const [k, v] of Object.entries(byGroup(ok.filter((x) => x.kind === "answer"), "s"))) {
    console.log(`  ${k.padEnd(19)} n ${String(v.n).padStart(2)}  answered ${pct(v.answered)}  verified ${pct(v.verified)}  facts ${pct(v.facts)}  cites gold ${pct(v.cites_gold)}`);
  }
  save({ kind: "agent", mode, secondTry: mode === "hybrid" ? secondTry : null, secondTries: tried, switched, vectors: embed ? name : null, model: settings.model, questions: rows.length, failed: rows.length - ok.length, usage, ...summary,
    groups: byGroup(ok.filter((x) => x.kind === "answer"), "s") });
}

// ---------- plain Gemini, no data ----------
async function evalBaseline() {
  const settings = readSettings();
  if (!settings.apiKey) throw new Error("GEMINI_API_KEY is not set");
  const callModel = geminiClient({ apiKey: settings.apiKey, model: settings.model });
  const qs = questions.filter((g) => g.answerable && g.must.length && !g.types.includes("show_sources"));
  const rows = [];
  for (const g of qs) {
    const history = g.prev ? `Earlier question: ${g.prev.q}\n` : "";
    const res = await callModel({
      contents: [{ role: "user", parts: [{ text: `${history}Answer this question about ball games (mobile, PC and classic) in at most 3 sentences. Give exact names and numbers if you know them.\n\nQuestion: ${g.q}` }] }],
      generationConfig: { temperature: 0 },
    });
    const text = (res.content.parts || []).map((p) => p.text || "").join(" ");
    const f = factsFound(text, g.must);
    rows.push({ id: g.id, group: g.group, s: { facts: f.all } });
    if (VERBOSE) console.log(`${f.all ? " " : "✗"} ${g.id} facts ${f.found}/${f.of}  ${g.q}`);
  }
  const all = mean(rows.map((r) => r.s));
  console.log(`\nPlain Gemini (${settings.model}, no data) on the golden ${SPLIT} split: ${rows.length} questions with required facts`);
  console.log(`all facts stated: ${pct(all.facts)}%`);
  for (const [k, v] of Object.entries(byGroup(rows, "s"))) console.log(`  ${k.padEnd(19)} n ${String(v.n).padStart(2)}  facts ${pct(v.facts)}`);
  save({ kind: "baseline", model: settings.model, questions: rows.length, all, groups: byGroup(rows, "s") });
}

const jobs = [["--search", evalSearch], ["--classify", evalClassify], ["--agent", evalAgent], ["--baseline", evalBaseline]].filter(([f]) => has(f));
if (!jobs.length) console.log("Say what to run: --search, --classify, --agent or --baseline (see the top of this file).");
for (const [, job] of jobs) await job();
