// Ranking scores for the Ask-the-data evals.
// ranked: card ids in the order the search returned them.
// rel: graded expected cards, {cardId: grade}, where 2 = answers the question and 1 = useful.

const best = (rel) => Math.max(0, ...Object.values(rel));

/** 1 if a card of the top grade (an answering card) is in the first k places, else 0. */
export function hitAt(ranked, rel, k) {
  const top = best(rel);
  return top > 0 && ranked.slice(0, k).some((id) => rel[id] === top) ? 1 : 0;
}

/** 1 / place of the first top-grade card; 0 if it is not in the list. */
export function reciprocalRank(ranked, rel) {
  const top = best(rel);
  const i = top > 0 ? ranked.findIndex((id) => rel[id] === top) : -1;
  return i < 0 ? 0 : 1 / (i + 1);
}

/** Normalised discounted cumulative gain over the first k places, with gain 2^grade - 1. */
export function ndcgAt(ranked, rel, k) {
  const gain = (g) => 2 ** g - 1;
  const dcg = ranked.slice(0, k).reduce((sum, id, i) => sum + gain(rel[id] || 0) / Math.log2(i + 2), 0);
  const ideal = Object.values(rel).sort((a, b) => b - a).slice(0, k)
    .reduce((sum, g, i) => sum + gain(g) / Math.log2(i + 2), 0);
  return ideal > 0 ? dcg / ideal : 0;
}

/** Share of the expected cards found in the first k places (out of at most k). */
export function recallAt(ranked, rel, k) {
  const want = Object.keys(rel).filter((id) => rel[id] > 0);
  if (!want.length) return 0;
  const got = ranked.slice(0, k).filter((id) => rel[id] > 0).length;
  return got / Math.min(want.length, k);
}

/** Average every numeric score across rows, rounded to 3 places. */
export function summarize(rows) {
  const out = { n: rows.length };
  if (!rows.length) return out;
  for (const key of Object.keys(rows[0])) {
    const vals = rows.map((r) => r[key]).filter((v) => typeof v === "number");
    if (vals.length) out[key] = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 1000) / 1000;
  }
  return out;
}

/**
 * End to end: 1 if an answer was shown and one of its kept statements cites a card of the top grade.
 * result: verifyAnswer() output; ranked: card ids in source order (S1 = ranked[0]).
 */
export function answeredFrom(result, ranked, rel) {
  if (!result || result.label === "none") return 0;
  const top = best(rel);
  return result.claims.some((c) => c.sources.some((s) => rel[ranked[Number(String(s).slice(1)) - 1]] === top)) ? 1 : 0;
}
