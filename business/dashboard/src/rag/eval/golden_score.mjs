// How a golden question is scored. Pure functions, so they are tested on their own (golden_score.test.mjs).
import { hitAt, reciprocalRank, ndcgAt, recallAt } from "./metrics.mjs";

export const K = 12;

/** A question's selectors -> {cardId: grade}, chosen from the data alone. Throws on a selector that matches nothing. */
export function resolveRel(g, index) {
  const rel = {};
  for (const [grade, kind, match] of g.rel || []) {
    const found = index.chunks.filter((c) => kind === "id" ? c.id === match
      : c.kind === kind && (match instanceof RegExp ? match.test(c.title) : c.title === match));
    if (!found.length) throw new Error(`${g.id}: no card matches [${kind}, ${match}]`);
    for (const c of found) rel[c.id] = Math.max(rel[c.id] || 0, grade);
  }
  return rel;
}

/** Ranking scores for card ids in the order a search returned them. */
export function retrievalScores(ranked, rel) {
  return {
    hit1: hitAt(ranked, rel, 1), hit3: hitAt(ranked, rel, 3), hit5: hitAt(ranked, rel, 5), hit12: hitAt(ranked, rel, K),
    mrr: reciprocalRank(ranked, rel), ndcg: ndcgAt(ranked, rel, K), recall: recallAt(ranked, rel, K),
  };
}

const plain = (s) => String(s).toLowerCase().replace(/\s+/g, " ");

/** {found: n, of: n, all: 0|1, missing: [...]}: required facts written in the text (case and spacing ignored). */
export function factsFound(text, must) {
  const t = plain(text);
  const missing = must.filter((m) => !t.includes(plain(m)));
  return { found: must.length - missing.length, of: must.length, all: missing.length ? 0 : 1, missing };
}

/** 1 if the classifier's type is one of the question's accepted types. */
export function typeOk(plan, g) {
  return plan && g.types.includes(plan.question_type) ? 1 : 0;
}

/** The text an answer shows: its kept statements (and, for a refusal, what the data says about why). */
export function answerText(result) {
  if (!result) return "";
  return [...(result.claims || []), ...(result.why || [])].map((c) => c.text).join(" ");
}

/** 1 if a kept statement cites a card of the top grade. ids: the reply's card ids in S1, S2… order. */
export function citesGold(result, ids, rel) {
  const top = Math.max(0, ...Object.values(rel));
  if (!result || result.label === "none" || top === 0) return 0;
  return result.claims.some((c) => c.sources.some((s) => rel[ids[Number(String(s).slice(1)) - 1]] === top)) ? 1 : 0;
}

/**
 * A show_sources reply: did it show a gold card, from the right file, with rows that match the card?
 * sources: the reply's sources list (business/ask/sources.py rows_for); rel: {cardId: grade}; files: accepted files.
 */
export function sourcesScores(sources, rel, files) {
  const list = sources || [];
  const gold = list.filter((s) => rel[s.id] === 2);
  const readable = gold.filter((s) => !s.error && s.rows?.length);
  const numbersOk = readable.filter((s) => !s.numbers?.checked || s.numbers.found === s.numbers.checked);
  return {
    shown: list.length ? 1 : 0,
    gold_card: gold.length ? 1 : 0,
    gold_first: list.length && rel[list[0].id] === 2 ? 1 : 0,
    right_file: readable.some((s) => files.includes(s.file)) ? 1 : 0,
    rows_read: gold.length ? readable.length / gold.length : 0,
    numbers_match: readable.length ? numbersOk.length / readable.length : 0,
  };
}

/** Mean of every numeric field across rows, rounded to 3 places, with n. */
export function mean(rows) {
  const out = { n: rows.length };
  if (!rows.length) return out;
  const keys = new Set(rows.flatMap((r) => Object.keys(r).filter((k) => typeof r[k] === "number")));
  for (const k of keys) {
    const v = rows.map((r) => r[k]).filter((x) => typeof x === "number");
    out[k] = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1000) / 1000;
  }
  return out;
}
