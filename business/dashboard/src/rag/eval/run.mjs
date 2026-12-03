// Ask-the-data evals: ranking scores, answer rates and refusals for the questions in questions.mjs.
// From dashboard/:
//   npm run eval                    score, and compare with the last saved run
//   npm run eval -- --save          also save this run to eval/history.json
//   npm run eval -- --check         exit 1 if a headline score dropped by more than 0.02 since the last saved run
//   npm run eval -- -v              list every question with where its answering card landed
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildIndex, search } from "../search.js";
import { verifyAnswer } from "../verify.js";
import { extractiveAnswer } from "../extractive.js";
import { hitAt, reciprocalRank, ndcgAt, recallAt, summarize } from "./metrics.mjs";
import { QUESTIONS } from "./questions.mjs";

const K = 12;
const TOLERANCE = 0.02;
const HEADLINE = ["hit3", "mrr", "ndcg", "recall", "answered", "refused"];
const here = dirname(fileURLToPath(import.meta.url));
const HISTORY = join(here, "history.json");
const args = new Set(process.argv.slice(2));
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

function runOne(q) {
  const prevEntities = q.prev ? search(index, q.prev).entities : [];
  const t0 = performance.now();
  const r = search(index, q.q, { prevEntities });
  const ms = performance.now() - t0;
  const label = verifyAnswer(extractiveAnswer(q.q, r, index), r.hits, r, index).label;
  const ranked = r.hits.map((h) => h.chunk.id);
  if (!q.answerable) return { q, label, ranked, scores: { refused: label === "none" ? 1 : 0 }, ms };
  const rel = resolve(q);
  const top = Math.max(...Object.values(rel));
  const place = ranked.findIndex((id) => rel[id] === top) + 1;
  return {
    q, label, ranked, rel, place, ms,
    scores: {
      hit1: hitAt(ranked, rel, 1), hit3: hitAt(ranked, rel, 3), hit12: hitAt(ranked, rel, K),
      mrr: reciprocalRank(ranked, rel), ndcg: ndcgAt(ranked, rel, K), recall: recallAt(ranked, rel, K),
      gate: r.enough ? 1 : 0, answered: label !== "none" ? 1 : 0, verified: label === "verified" ? 1 : 0,
    },
  };
}

function scoreSet(results) {
  const inScope = summarize(results.filter((x) => x.q.answerable).map((x) => x.scores));
  const out = summarize(results.filter((x) => !x.q.answerable).map((x) => x.scores));
  return { ...inScope, n: inScope.n, outOfScope: out.n, refused: out.refused ?? null };
}

const pct = (v) => (v == null ? "   –" : `${(v * 100).toFixed(1).padStart(5)}%`);
const quantile = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

function main() {
  const results = QUESTIONS.map(runOne);
  const all = scoreSet(results);
  const tune = scoreSet(results.filter((x) => x.q.split === "tune"));
  const holdout = scoreSet(results.filter((x) => x.q.split === "holdout"));
  const ms = results.map((x) => x.ms);

  const rows = [["Hit@1 (answer card ranked first)", "hit1"], ["Hit@3", "hit3"], ["Hit@12 (in the passages used)", "hit12"],
    ["MRR (1 / place of answer card)", "mrr"], ["nDCG@12 (whole top 12, graded)", "ndcg"], ["Recall@12 (expected cards found)", "recall"],
    ["Passed the evidence gate (in scope)", "gate"], ["Answered (in scope, not refused)", "answered"], ["Verified (in scope)", "verified"], ["Refused (out of scope, correct)", "refused"]];
  console.log(`\nAsk-the-data evals: ${all.n} questions in scope, ${all.outOfScope} out of scope (index built ${index.meta?.built ?? "?"})\n`);
  console.log(`${"".padEnd(36)}${"all".padStart(7)}${"tune".padStart(7)}${"holdout".padStart(9)}`);
  for (const [name, key] of rows) console.log(`${name.padEnd(36)}${pct(all[key]).padStart(7)}${pct(tune[key]).padStart(7)}${pct(holdout[key]).padStart(9)}`);
  console.log(`\nSearch time per question: ${quantile(ms, 0.5).toFixed(1)} ms median, ${quantile(ms, 0.95).toFixed(1)} ms 95th percentile`);

  console.log(`\n${"By group".padEnd(20)}${"n".padStart(4)}${"Hit@3".padStart(8)}${"MRR".padStart(8)}${"nDCG".padStart(8)}${"Answered".padStart(10)}`);
  for (const group of [...new Set(QUESTIONS.map((q) => q.group))]) {
    const s = scoreSet(results.filter((x) => x.q.group === group));
    if (group === "out of scope") console.log(`${group.padEnd(20)}${String(s.outOfScope).padStart(4)}${"refused".padStart(24)}${pct(s.refused).padStart(10)}`);
    else console.log(`${group.padEnd(20)}${String(s.n).padStart(4)}${pct(s.hit3).padStart(8)}${pct(s.mrr).padStart(8)}${pct(s.ndcg).padStart(8)}${pct(s.answered).padStart(10)}`);
  }

  const misses = results.filter((x) => x.q.answerable && !x.scores.hit12);
  const low = results.filter((x) => x.q.answerable && x.scores.hit12 && !x.scores.hit3);
  const refusedWrongly = results.filter((x) => x.q.answerable && !x.scores.answered);
  const answeredWrongly = results.filter((x) => !x.q.answerable && !x.scores.refused);
  const list = (title, xs, fmt) => { if (xs.length) { console.log(`\n${title} (${xs.length}):`); for (const x of xs) console.log(`  [${x.q.split}] ${x.q.q}${fmt ? "  " + fmt(x) : ""}`); } };
  list("Answer card not in the top 12", misses, (x) => `-> got ${x.ranked.slice(0, 3).join(" | ")}`);
  list("Answer card in the top 12 but below 3rd", low, (x) => `-> place ${x.place}`);
  list("In scope but answered \"No evidence\"", refusedWrongly, (x) => x.scores.gate ? "(passed the gate; the answer writer found nothing backed)" : "(stopped at the evidence gate)");
  list("Out of scope but answered", answeredWrongly, (x) => `-> ${x.label}, top ${x.ranked[0]}`);

  if (args.has("-v")) {
    console.log("\nEvery question:");
    for (const x of results) console.log(`  ${x.q.answerable ? `place ${String(x.place || "-").padStart(2)}` : "out     "}  ${x.label.padEnd(8)} ${x.q.q}`);
  }

  const history = existsSync(HISTORY) ? JSON.parse(readFileSync(HISTORY, "utf8")) : [];
  const last = history.at(-1);
  let regressed = [];
  if (last) {
    console.log(`\nChange since the last saved run (${last.date.slice(0, 10)}, ${last.commit}):`);
    for (const key of HEADLINE) {
      const d = (all[key] ?? 0) - (last.all[key] ?? 0);
      const flag = d < -TOLERANCE ? "  <- dropped" : "";
      if (flag) regressed.push(key);
      console.log(`  ${key.padEnd(9)} ${pct(last.all[key])} -> ${pct(all[key])}  (${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)} points)${flag}`);
    }
  } else console.log("\nNo saved run yet: save this one as the baseline with --save");

  if (args.has("--save")) {
    let commit = "unknown";
    try { commit = execSync("git rev-parse --short HEAD", { cwd: here }).toString().trim(); } catch {}
    history.push({ date: new Date().toISOString(), commit, index: index.meta?.built ?? null, questions: QUESTIONS.length, all, tune, holdout });
    writeFileSync(HISTORY, JSON.stringify(history, null, 2) + "\n");
    console.log(`\nSaved to ${HISTORY}`);
  }
  if (args.has("--check") && regressed.length) {
    console.log(`\nFAILED: ${regressed.join(", ")} dropped by more than ${TOLERANCE * 100} points`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
