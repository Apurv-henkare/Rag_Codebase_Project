// Ask-the-data evals: ranking scores, answer rates and refusals for the questions in questions.mjs.
// From dashboard/:
//   npm run eval                    score search-only mode, and compare with the last saved run
//   npm run eval -- --agent         also run the Gemini agent on every question and compare it with search-only
//                                   (needs GEMINI_API_KEY in the environment or the repo's .env; sends passages to Google)
//   npm run eval -- --agent --max 20   the agent on 20 questions spread across the groups
//   npm run eval -- --save          save this run to eval/history.json (refused if any question failed to run)
//   npm run eval -- --check         exit 1 if a headline score dropped by more than 2 points since the last saved run
//   npm run eval -- -v              list every question with where its answering card landed
//   npm run eval -- --hybrid        hybrid search (BM25 + dense vectors, see dense.js) instead of the page's BM25, compared
//                                   with BM25 on the same questions; with --agent the agent searches with it too
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { attachVectors, buildIndex, search } from "../search.js";
import { loadEmbedder, loadVectors } from "../dense.js";
import { verifyAnswer } from "../verify.js";
import { extractiveAnswer } from "../extractive.js";
import { askQuestion } from "../agent/ask.js";
import { geminiClient, readSettings } from "../agent/gemini.js";
import { hitAt, reciprocalRank, ndcgAt, recallAt, summarize, answeredFrom } from "./metrics.mjs";
import { QUESTIONS } from "./questions.mjs";

const K = 12;
const TOLERANCE = 0.02;
const HEADLINE = ["hit3", "mrr", "ndcg", "recall", "answered", "from", "refused"];
const here = dirname(fileURLToPath(import.meta.url));
const HISTORY = join(here, "history.json");
const argv = process.argv.slice(2);
const args = new Set(argv);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const index = buildIndex(JSON.parse(readFileSync(join(here, "..", "index.json"), "utf8")));

/** Turn a question's selectors into {cardId: grade}, chosen from the data alone. Fails loudly on a bad selector. */
export function resolve(q, idx = index) {
  const rel = {};
  for (const [grade, kind, match, many] of q.rel) {
    const found = idx.chunks.filter((c) => kind === "id" ? c.id === match
      : c.kind === kind && (match instanceof RegExp ? match.test(c.title) : c.title === match));
    if (!found.length) throw new Error(`${q.id}: no card matches [${kind}, ${match}]`);
    if (found.length > 6 && many !== "many") throw new Error(`${q.id}: [${kind}, ${match}] matches ${found.length} cards; mark it "many" if that is intended`);
    for (const c of found) rel[c.id] = Math.max(rel[c.id] || 0, grade);
  }
  if (q.answerable && !Object.values(rel).includes(2)) throw new Error(`${q.id}: no card is graded 2`);
  return rel;
}

// one question's scores, from the card ids in source order, the checked answer and whether the evidence gate passed
function score(q, { ranked, result, enough, ms, extra = {} }) {
  const label = result.label;
  if (!q.answerable) return { q, label, ranked, ms, ...extra, scores: { refused: label === "none" ? 1 : 0 } };
  const rel = resolve(q);
  const top = Math.max(...Object.values(rel));
  const place = ranked.findIndex((id) => rel[id] === top) + 1;
  return {
    q, label, ranked, rel, place, ms, ...extra,
    scores: {
      hit1: hitAt(ranked, rel, 1), hit3: hitAt(ranked, rel, 3), hit12: hitAt(ranked, rel, K),
      mrr: reciprocalRank(ranked, rel), ndcg: ndcgAt(ranked, rel, K), recall: recallAt(ranked, rel, K),
      gate: enough ? 1 : 0, answered: label !== "none" ? 1 : 0, verified: label === "verified" ? 1 : 0,
      from: answeredFrom(result, ranked, rel),
    },
  };
}

let qvecs = null, embedOne = null; // --hybrid: question vectors, and the embedder for the agent's own searches

function runSearch(q) {
  const prevEntities = q.prev ? search(index, q.prev).entities : [];
  const t0 = performance.now();
  const r = search(index, q.q, { prevEntities, qvec: qvecs?.get(q.id) || null });
  const ms = performance.now() - t0;
  const result = verifyAnswer(extractiveAnswer(q.q, r, index), r.hits, r, index);
  return score(q, { ranked: r.hits.map((h) => h.chunk.id), result, enough: r.enough, ms });
}

async function runWithAgent(q, callModel) {
  const prevEntities = q.prev ? search(index, q.prev).entities : [];
  const history = q.prev ? [{ q: q.prev, answer: "" }] : [];
  const t0 = performance.now();
  try {
    // the server's pipeline without the classifier (every question is answered, as this set expects); with --hybrid
    // an answer that is not Verified gets the second try with BM25 (ask.js); --one-try turns that off
    const out = await askQuestion(index, { q: q.q, prevEntities, history }, { callModel, embed: embedOne, secondTry: !args.has("--one-try") });
    return score(q, { ranked: out.hits.map((h) => h.chunk.id), result: out.result, enough: out.enough, ms: performance.now() - t0,
      extra: { steps: out.steps, usage: out.usage, stopped: out.stopped } });
  } catch (e) {
    const r = score(q, { ranked: [], result: { label: "none", claims: [] }, enough: false, ms: performance.now() - t0, extra: { error: e.code || e.message } });
    if (!q.answerable) r.scores.refused = 0; // a failed run is not a refusal
    return r;
  }
}

function scoreSet(results) {
  const inScope = summarize(results.filter((x) => x.q.answerable).map((x) => x.scores));
  const out = summarize(results.filter((x) => !x.q.answerable).map((x) => x.scores));
  return { ...inScope, n: inScope.n, outOfScope: out.n, refused: out.refused ?? null };
}

const pct = (v) => (v == null ? "   –" : `${(v * 100).toFixed(1).padStart(5)}%`);
const quantile = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const ROWS = [["Hit@1 (answer card ranked first)", "hit1"], ["Hit@3", "hit3"], ["Hit@12 (in the passages used)", "hit12"],
  ["MRR (1 / place of answer card)", "mrr"], ["nDCG@12 (whole top 12, graded)", "ndcg"], ["Recall@12 (expected cards found)", "recall"],
  ["Passed the evidence gate (in scope)", "gate"], ["Answered (in scope, not refused)", "answered"],
  ["Answered from an answer card", "from"], ["Verified (in scope)", "verified"], ["Refused (out of scope, correct)", "refused"]];

function report(title, results) {
  const all = scoreSet(results);
  const tune = scoreSet(results.filter((x) => x.q.split === "tune"));
  const holdout = scoreSet(results.filter((x) => x.q.split === "holdout"));
  const ms = results.map((x) => x.ms);
  console.log(`\n${title}: ${all.n} questions in scope, ${all.outOfScope} out of scope (index built ${index.meta?.built ?? "?"})\n`);
  console.log(`${"".padEnd(36)}${"all".padStart(7)}${"tune".padStart(7)}${"holdout".padStart(9)}`);
  for (const [name, key] of ROWS) console.log(`${name.padEnd(36)}${pct(all[key]).padStart(7)}${pct(tune[key]).padStart(7)}${pct(holdout[key]).padStart(9)}`);
  const unit = Math.max(...ms) > 2000 ? [1000, "s"] : [1, "ms"];
  console.log(`\nTime per question: ${(quantile(ms, 0.5) / unit[0]).toFixed(1)} ${unit[1]} median, ${(quantile(ms, 0.95) / unit[0]).toFixed(1)} ${unit[1]} 95th percentile`);

  console.log(`\n${"By group".padEnd(20)}${"n".padStart(4)}${"Hit@3".padStart(8)}${"MRR".padStart(8)}${"nDCG".padStart(8)}${"Answered".padStart(10)}${"From card".padStart(11)}`);
  for (const group of [...new Set(results.map((x) => x.q.group))]) {
    const s = scoreSet(results.filter((x) => x.q.group === group));
    if (group === "out of scope") console.log(`${group.padEnd(20)}${String(s.outOfScope).padStart(4)}${"refused".padStart(24)}${pct(s.refused).padStart(10)}`);
    else console.log(`${group.padEnd(20)}${String(s.n).padStart(4)}${pct(s.hit3).padStart(8)}${pct(s.mrr).padStart(8)}${pct(s.ndcg).padStart(8)}${pct(s.answered).padStart(10)}${pct(s.from).padStart(11)}`);
  }

  const list = (head, xs, fmt) => { if (xs.length) { console.log(`\n${head} (${xs.length}):`); for (const x of xs) console.log(`  [${x.q.split}] ${x.q.q}${fmt ? "  " + fmt(x) : ""}`); } };
  const ok = results.filter((x) => !x.error);
  list("Failed to run", results.filter((x) => x.error), (x) => `-> ${x.error}`);
  list("Answer card not in the top 12", ok.filter((x) => x.q.answerable && !x.scores.hit12), (x) => `-> got ${x.ranked.slice(0, 3).join(" | ")}`);
  list("Answer card in the top 12 but below 3rd", ok.filter((x) => x.q.answerable && x.scores.hit12 && !x.scores.hit3), (x) => `-> place ${x.place}`);
  list("In scope but answered \"No evidence\"", ok.filter((x) => x.q.answerable && !x.scores.answered),
    (x) => x.scores.gate ? "(passed the gate; nothing backed was written)" : "(stopped at the evidence gate)");
  list("Answered, but not from an answer card", ok.filter((x) => x.q.answerable && x.scores.answered && !x.scores.from));
  list("Out of scope but answered", ok.filter((x) => !x.q.answerable && !x.scores.refused), (x) => `-> ${x.label}, top ${x.ranked[0]}`);
  if (args.has("-v")) {
    console.log("\nEvery question:");
    for (const x of results) {
      const how = x.steps ? `  [${x.steps.map((s) => s.tool === "search_data" ? `"${s.query}"` : `rank ${s.args.by}`).join(", ")}]` : "";
      console.log(`  ${x.q.answerable ? `place ${String(x.place || "-").padStart(2)}` : "out     "}  ${x.label.padEnd(8)} ${x.q.q}${how}`);
    }
  }
  return { all, tune, holdout };
}

// spread a small run across the groups: every k-th question
function pick(qs, max) {
  if (!max || max >= qs.length) return qs;
  const step = qs.length / max;
  return Array.from({ length: max }, (_, i) => qs[Math.floor(i * step)]);
}

async function main() {
  const only = opt("--only");
  const questions = QUESTIONS.filter((q) => !only || q.group.includes(only));
  let bm25Run = null;
  if (args.has("--hybrid")) {
    bm25Run = questions.map(runSearch);
    const vectors = loadVectors(index, opt("--vectors") || undefined);
    if (vectors.error) { console.error(`No vectors for this index (${vectors.error}): run npm run embed first.`); process.exit(2); }
    attachVectors(index, vectors);
    const embed = await loadEmbedder(vectors.model);
    embedOne = async (t) => (await embed(t))[0];
    qvecs = new Map();
    for (const q of questions) qvecs.set(q.id, await embedOne(q.q));
  }
  const searchRun = questions.map(runSearch);
  let mode = args.has("--hybrid") ? "search-hybrid" : "search", results = searchRun, model = null, usage = null;

  if (args.has("--agent")) {
    const settings = readSettings();
    if (!settings.apiKey) {
      console.error("The agent needs GEMINI_API_KEY, in the environment or in the .env file at the repo root. Nothing was sent.");
      process.exit(2);
    }
    mode = args.has("--hybrid") ? "agent-hybrid" : "agent"; model = settings.model;
    const callModel = geminiClient({ apiKey: settings.apiKey, model });
    const chosen = pick(questions, Number(opt("--max")) || 0);
    console.error(`Running the agent (${model}) on ${chosen.length} questions; passages are sent to Google…`);
    results = [];
    for (const [i, q] of chosen.entries()) {
      const r = await runWithAgent(q, callModel);
      results.push(r);
      console.error(`  ${String(i + 1).padStart(3)}/${chosen.length} ${r.error ? `failed: ${r.error}` : r.label.padEnd(8)} ${q.q}`);
      if (r.error && ["bad_key", "no_key", "bad_request"].includes(r.error)) { console.error("Stopping: this error will repeat for every question."); break; }
    }
    usage = results.reduce((u, r) => ({ calls: u.calls + (r.usage?.calls || 0), in: u.in + (r.usage?.in || 0), out: u.out + (r.usage?.out || 0) }), { calls: 0, in: 0, out: 0 });
  }

  const scores = report(mode.startsWith("agent") ? `Gemini agent (${model}${qvecs ? ", hybrid search" : ""})` : `Ask-the-data evals, search-only${qvecs ? ", hybrid search" : ""}`, results);
  if (bm25Run && !mode.startsWith("agent")) {
    const base = scoreSet(bm25Run);
    console.log("\nHybrid vs BM25 on the same questions:");
    for (const [name, key] of ROWS) {
      const d = (scores.all[key] ?? 0) - (base[key] ?? 0);
      console.log(`  ${name.padEnd(36)} ${pct(base[key])} -> ${pct(scores.all[key])}  (${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)} points)`);
    }
  }
  if (mode.startsWith("agent")) {
    const same = new Set(results.map((r) => r.q.id));
    const base = scoreSet(searchRun.filter((r) => same.has(r.q.id)));
    console.log(`\nAgent vs search-only on the same ${results.length} questions:`);
    for (const [name, key] of ROWS.filter(([, k]) => ["hit3", "gate", "answered", "from", "verified", "refused"].includes(k))) {
      const d = (scores.all[key] ?? 0) - (base[key] ?? 0);
      console.log(`  ${name.padEnd(36)} ${pct(base[key])} -> ${pct(scores.all[key])}  (${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)} points)`);
    }
    const n = results.length || 1;
    console.log(`  Per question: ${(usage.calls / n).toFixed(1)} model calls, ${Math.round(usage.in / n).toLocaleString("en-US")} tokens in, ${Math.round(usage.out / n).toLocaleString("en-US")} out`);
  }

  const history = existsSync(HISTORY) ? JSON.parse(readFileSync(HISTORY, "utf8")) : [];
  const last = history.filter((h) => (h.mode || "search") === mode && !h.subset).at(-1);
  const regressed = [];
  const subset = Boolean(only || opt("--max"));
  if (last && !subset) {
    console.log(`\nChange since the last saved ${mode} run (${last.date.slice(0, 10)}, ${last.commit}):`);
    for (const key of HEADLINE.filter((k) => last.all[k] != null)) {
      const d = (scores.all[key] ?? 0) - last.all[key];
      const flag = d < -TOLERANCE ? "  <- dropped" : "";
      if (flag) regressed.push(key);
      console.log(`  ${key.padEnd(9)} ${pct(last.all[key])} -> ${pct(scores.all[key])}  (${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)} points)${flag}`);
    }
  } else if (!last) console.log(`\nNo saved ${mode} run yet: save this one as the baseline with --save`);

  if (args.has("--save")) {
    const failed = results.filter((r) => r.error).length;
    if (failed) {
      console.log(`\nNot saved: ${failed} question(s) failed to run. Run again when the model is reachable.`);
    } else {
      let commit = "unknown";
      try { commit = execSync("git rev-parse --short HEAD", { cwd: here }).toString().trim(); } catch {}
      history.push({ date: new Date().toISOString(), commit, mode, ...(model ? { model, usage } : {}), ...(subset ? { subset: true } : {}),
        index: index.meta?.built ?? null, questions: results.length, ...scores });
      writeFileSync(HISTORY, JSON.stringify(history, null, 2) + "\n");
      console.log(`\nSaved to ${HISTORY}`);
    }
  }
  if (args.has("--check") && regressed.length) {
    console.log(`\nFAILED: ${regressed.join(", ")} dropped by more than ${TOLERANCE * 100} points`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
