// The search-only answer, used where Claude isn't available (local runs, or the viewer said no).
// Every statement is a sentence copied from a passage, so its wording is backed by construction.
// What decides the label is coverage: which of the question's words the chosen sentences answer.
import { expandTerms, idf, synonymHit } from "./search.js";
import { GENERIC, norm, sentences, tokenize } from "./text.js";

const MISSING = /\b(not published|no public source|publishes no|publish no|none published|not available|missing|no .{0,30} (is|are) available|financials missing)\b/i;
const ASKS_IF_KNOWN = /\b(known|publish\w*|public|available|is there|are there|do we have|does the data|exist\w*|any (data|figures?|numbers?))\b/i;
const MAX_CLAIMS = 5;
const KEEP_RATIO = 0.3; // drop sentences scoring under 30% of the best one

/** Returns a reply-shaped object ({answerable, claims, gaps, followups}) for verifyAnswer(). */
export function extractiveAnswer(question, retrieval, index) {
  const { hits, entities, intents } = retrieval;
  if (!retrieval.enough || !hits.length) return { answerable: false, claims: [], gaps: [], followups: [] };

  // the words that carry the question, apart from the names in it ("complain" in "complain about Stack Ball")
  const entityWords = new Set(entities.flatMap((k) => (index.entities[k]?.aliases || []).flatMap((a) => tokenize(a))));
  const { base, extra } = expandTerms(question);
  const ask = base.filter((t) => !GENERIC.has(t) && !entityWords.has(t) && !/^\d/.test(t));
  const extraW = extra.filter((t) => !entityWords.has(t));
  const linked = new Set(entities);
  const opinion = intents.includes("opinion");
  const topScore = hits[0]?.score || 1;

  const scored = [];
  hits.forEach((h, i) => {
    const sid = `S${i + 1}`;
    const c = h.chunk;
    const isReview = c.kind === "review";
    const text = c.kind === "game" ? c.text.replace(/Store description starts: ".*$/s, "") : c.text;
    const parts = isReview ? [text] : sentences(text);
    // a passage about something else than what the question names is a weak source
    const onTopic = !linked.size || (c.entities || []).some((e) => linked.has(e)) || c.kind === "doc" || c.kind === "model";
    parts.forEach((s, j) => {
      const toks = new Set(tokenize(s));
      let score = 0;
      const covers = [];
      for (const t of ask) if (synonymHit(t, toks)) { score += idf(index, t); covers.push(t); }
      for (const t of extraW) if (toks.has(t)) score += 0.4 * idf(index, t);
      if (!score) return; // a sentence must answer some word of the question, not just repeat a name
      const n = " " + norm(s) + " ";
      const named = [...linked].some((k) => (index.entities[k]?.aliases || []).some((a) => n.includes(" " + a + " ")));
      if (named) score *= 1.15;
      if (isReview && !opinion) score *= 0.4;
      if (!onTopic) score *= 0.25;
      score *= Math.sqrt(h.score / topScore); // a sentence is only as good as its passage
      scored.push({ sid, s, score, i, j, review: isReview, covers, lead: j === 0 ? null : sentences(text)[0] });
    });
  });
  scored.sort((a, b) => b.score - a.score);

  const best = scored[0];
  const claims = [], perSource = new Map();
  let reviews = 0;
  for (const x of scored) {
    if (claims.length >= MAX_CLAIMS || x.score < best.score * KEEP_RATIO) break;
    if ((perSource.get(x.sid) || 0) >= 2) continue;
    if (x.review && (reviews >= 2 || !opinion)) continue;
    perSource.set(x.sid, (perSource.get(x.sid) || 0) + 1);
    if (x.review) reviews++;
    claims.push({ text: x.s, sources: [x.sid], covers: x.covers, order: x.i * 100 + x.j });
  }
  // a sentence like "Revenue: not published." needs its card's first sentence to say what it is about
  for (const c of [...claims]) {
    const x = scored.find((y) => y.s === c.text && y.sid === c.sources[0]);
    if (x?.lead && x.j > 0 && !claims.some((k) => k.sources[0] === c.sources[0] && k.order % 100 === 0) && claims.length < MAX_CLAIMS + 2) {
      claims.push({ text: x.lead, sources: [c.sources[0]], covers: [], order: x.i * 100 });
    }
  }
  claims.sort((a, b) => a.order - b.order);

  // gaps: question words that none of the chosen sentences answer
  const covered = new Set(claims.flatMap((c) => c.covers));
  const words = (question.match(/[\p{L}\p{N}']+/gu) || []).filter((w) => tokenize(w).length);
  const uncovered = ask.filter((t) => !covered.has(t));
  const shown = uncovered.map((t) => words.find((w) => tokenize(w)[0] === t) || t);
  const gaps = shown.length ? [`The data found doesn't answer: ${shown.join(", ")}`] : [];
  claims.forEach((c) => { delete c.order; delete c.covers; });

  // the best answer the data has is "this is not published"
  if (best && MISSING.test(best.s) && !ASKS_IF_KNOWN.test(question)) {
    return { answerable: false, claims: claims.filter((c) => MISSING.test(c.text) || claims.indexOf(c) === 0), gaps: [], followups: [] };
  }
  return { answerable: claims.length > 0, claims, gaps, followups: [] };
}
