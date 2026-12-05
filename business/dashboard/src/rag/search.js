// Retrieval for "Ask the data": BM25F over title + text, entity linking, intent priors, diversity caps
// and an evidence threshold. Runs in the browser and in node (selftest.mjs).
// Hybrid search (Node only, when the card vectors and the question's vector are given): the BM25F ranking above
// and a dense ranking (cosine similarity of embeddings, dense.js) are merged with Reciprocal Rank Fusion.
import { GENERIC, contentTokens, norm, tokenize } from "./text.js";

const K1 = 1.2, B = 0.75, W_TITLE = 3, W_TEXT = 1;
const TOP_K = 12;
const CAP_REVIEW = 4, CAP_SAME = 3, CAP_TITLE = 3;
// hybrid search: each ranking gives a card 1 / (RRF_K + place); the first FUSE_DEPTH places of each list take part.
//   rrf        plain RRF of the BM25F ranking and the raw dense ranking
//   rrf_prior  the same, with the question's intent priors applied to the dense list
//   hybrid     the dense list scored like the BM25F one (similarity mixed with the entity match, then intent priors),
//              and no dense list for a follow-up whose subject comes from the previous question ("and who made it?")
export const MODES = ["bm25", "dense", "rrf", "rrf_prior", "hybrid"];
export const DEFAULT_MODE = "hybrid";
const RRF_K = 60, FUSE_DEPTH = 50;
export const DENSE_WEIGHT = 0.3; // how much the dense list counts in the fusion, next to BM25's 1 (chosen on the dev questions, see eval/golden_log.md)

// question words -> extra search words (all stemmed later)
const SYNONYMS = {
  ad: "ads advert advertis commercial",
  ads: "advert advertis commercial",
  advert: "ads",
  commercial: "ads",
  complain: "complaint criticis negative",
  complaint: "complain criticis negative",
  hate: "complaint negative criticis",
  dislike: "complaint negative",
  love: "praise positive",
  like: "praise positive",
  praise: "positive",
  cost: "price",
  price: "cost",
  earn: "revenue sales",
  money: "revenue sales price",
  income: "revenue",
  profit: "revenue",
  sold: "sales units copies",
  sell: "sales units copies",
  sales: "sold units copies",
  download: "installs",
  install: "installs",
  popular: "ratings installs interest",
  old: "age demographics",
  age: "demographics gender",
  gender: "demographics age",
  demographic: "age gender",
  country: "countries store",
  where: "country countries",
  language: "languages",
  accurate: "accuracy",
  accuracy: "f1",
  reliable: "accuracy caveat",
  trend: "interest search",
  search: "interest",
  bug: "crash freez",
  crash: "freez load",
  level: "levels",
  made: "developer publisher",
  make: "developer publisher",
  maker: "developer publisher",
  develop: "developer",
  highest: "best top",
  best: "highest top",
  hard: "difficult",
  difficult: "hard",
};

const INTENTS = [
  ["money", /\b(revenue|sales?|sold|sell|earn\w*|money|income|price\w*|cost\w*|budget|profit\w*|copies|units|paid|free|monetis\w*|monetiz\w*|iap|in-app|purchases?)\b/i,
    { figure: 2.2, catalogue: 1.8, game: 1.5, doc: 1.3, model: 0.8, review: 0.5, title: 0.7 }],
  ["opinion", /\b(complain\w*|hate|love|like|liked|praise\w*|say|said|think|opinion\w*|feel|problems?|issues?|annoy\w*|ads|adverts?|fun|bugs?|crash\w*|review\w*|players? (want|ask))\b/i,
    { theme: 2.0, game_themes: 1.9, group_themes: 1.7, review: 0.9, game: 0.8, title: 0.4 }],
  ["place", /\b(countr\w*|where|region\w*|language\w*|nation\w*|world ?wide|global)\b/i,
    { country: 2.2, language: 2.0, group_themes: 1.3, review: 0.6, title: 0.4 }],
  ["trend", /\b(trend\w*|over time|popular\w*|searche?s?|searched|interest|peak\w*|declin\w*|history|histor\w*|years?|decade|era|nostalgi\w*)\b/i,
    { trend: 2.2, group_themes: 1.2, catalogue: 1.3, title: 0.8, review: 0.6 }],
  ["method", /\b(how (was|were|is|are) (this|the|it|data|model)|method\w*|model\w*|accura\w*|reliab\w*|trust\w*|sources?|sampl\w*|bias\w*|limit\w*|caveat\w*|collected|f1|precision|recall|clusters?|themes? (made|built))\b/i,
    { doc: 2.4, model: 2.2, review: 0.4, title: 0.4 }],
  ["design", /\b(features?|levels?|controls?|tilt|swipe|offline|multiplayer|leaderboards?|checkpoints?|skins?|boss\w*|design\w*|editor)\b/i,
    { model: 1.6, game: 1.3, game_themes: 1.2, review: 0.7 }],
  ["demographic", /\b(age|ages|old|young|gender|male|female|kids?|children|adults?|demograph\w*)\b/i,
    { doc: 2.5, review: 0.5 }],
];
const DEFAULT_PRIOR = { review: 0.7, title: 0.55 };

/** Build the in-memory index from the shipped JSON ({fields, chunks: arrays, entities}). */
export function buildIndex(raw) {
  const F = raw.fields;
  const chunks = raw.chunks.map((row) => Object.fromEntries(F.map((f, i) => [f, row[i]])));
  const caveats = raw.meta?.caveats || [];
  const postings = new Map(); // term -> [docIndex, tfTitle, tfText, ...] flat
  const lenTitle = new Float32Array(chunks.length);
  const lenText = new Float32Array(chunks.length);
  let sumT = 0, sumX = 0;
  chunks.forEach((c, i) => {
    c.caveatText = c.caveat == null ? null : caveats[c.caveat] ?? null;
    const tt = tokenize(c.title), tx = tokenize(c.text);
    lenTitle[i] = tt.length; lenText[i] = tx.length; sumT += tt.length; sumX += tx.length;
    const tf = new Map();
    for (const t of tt) { const v = tf.get(t) || [0, 0]; v[0]++; tf.set(t, v); }
    for (const t of tx) { const v = tf.get(t) || [0, 0]; v[1]++; tf.set(t, v); }
    for (const [t, [a, b]] of tf) {
      let p = postings.get(t);
      if (!p) postings.set(t, (p = []));
      p.push(i, a, b);
    }
    c.tokenSet = null; // filled lazily for checking
  });
  // aliases -> entity keys; entity key -> chunk indexes
  const aliasMap = new Map();
  for (const [key, e] of Object.entries(raw.entities)) {
    for (const a of e.aliases) {
      if (!aliasMap.has(a)) aliasMap.set(a, []);
      aliasMap.get(a).push(key);
    }
  }
  const byEntity = new Map();
  chunks.forEach((c, i) => {
    for (const e of c.entities || []) {
      if (!byEntity.has(e)) byEntity.set(e, []);
      byEntity.get(e).push(i);
    }
  });
  const maxAliasWords = Math.max(...[...aliasMap.keys()].map((a) => a.split(" ").length));
  return {
    chunks, postings, lenTitle, lenText, N: chunks.length,
    avgT: sumT / chunks.length || 1, avgX: sumX / chunks.length || 1,
    entities: raw.entities, aliasMap, byEntity, maxAliasWords, meta: raw.meta,
  };
}

export function idf(index, term) {
  const p = index.postings.get(term);
  const df = p ? p.length / 3 : 0;
  return Math.log(1 + (index.N - df + 0.5) / (df + 0.5));
}

/** Entities named in a text: longest alias matches, scanning word n-grams. Returns entity keys. */
export function linkEntities(index, text) {
  const ws = norm(text).split(" ").filter(Boolean);
  const found = new Set();
  const used = new Array(ws.length).fill(false);
  for (let n = Math.min(index.maxAliasWords, ws.length); n >= 1; n--) {
    for (let i = 0; i + n <= ws.length; i++) {
      if (used.slice(i, i + n).some(Boolean)) continue;
      const span = ws.slice(i, i + n).join(" ");
      const keys = index.aliasMap.get(span);
      if (!keys) continue;
      // "Helix Jump" names that game exactly; look-alikes such as "Helix Jump: Animal Rescue" drop out
      const exact = keys.filter((k) => norm(index.entities[k].name) === span);
      (exact.length ? exact : keys).forEach((k) => found.add(k));
      for (let j = i; j < i + n; j++) used[j] = true;
    }
  }
  return [...found];
}

export function detectIntents(question) {
  return INTENTS.filter(([, re]) => re.test(question)).map(([name]) => name);
}

function priorFor(kind, intents) {
  const set = INTENTS.filter(([name, , table]) => intents.includes(name) && table[kind] != null).map(([, , table]) => table[kind]);
  return set.length ? Math.max(...set) : DEFAULT_PRIOR[kind] ?? 1;
}

export { expand as expandTerms };

function expand(question) {
  const base = tokenize(question);
  const extra = [];
  for (const w of question.toLowerCase().match(/[a-z]+/g) || []) {
    const syn = SYNONYMS[w] || SYNONYMS[w.replace(/s$/, "")];
    if (syn) extra.push(...tokenize(syn));
  }
  return { base: [...new Set(base)], extra: [...new Set(extra.filter((t) => !base.includes(t)))] };
}

/** Give an index its card vectors (dense.js loadVectors), so search() can do hybrid search. */
export function attachVectors(index, vectors) {
  index.vectors = vectors && !vectors.error ? vectors : null;
  return index;
}

/** Cosine similarity of one card with a question vector. */
function cosine(vectors, i, qvec) {
  const { q, scales, dim } = vectors;
  let dot = 0;
  for (let j = 0, off = i * dim; j < dim; j++) dot += q[off + j] * qvec[j];
  return dot * scales[i];
}

/** The `depth` cards most similar to a question vector: [{i, cos}], best first. */
export function denseRank(vectors, qvec, depth = FUSE_DEPTH) {
  const { q, scales, dim, count } = vectors;
  const sims = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let dot = 0;
    const off = i * dim;
    for (let j = 0; j < dim; j++) dot += q[off + j] * qvec[j];
    sims[i] = dot * scales[i];
  }
  const top = [];
  let floor = -Infinity;
  for (let i = 0; i < count; i++) {
    if (top.length >= depth && sims[i] <= floor) continue;
    top.push({ i, cos: sims[i] });
    if (top.length > depth * 4) { top.sort((a, b) => b.cos - a.cos); top.length = depth; floor = top[depth - 1].cos; }
  }
  return top.sort((a, b) => b.cos - a.cos).slice(0, depth);
}

/**
 * Find the passages for a question.
 * mode: "bm25" (the browser's search), "dense" (embeddings only), "hybrid" (BM25 + dense, RRF) or "hybrid_prior"
 * (the same, with the question's intent priors applied to the dense list too). Without vectors it is always "bm25".
 * @returns {{hits: {chunk, index, score, matched: string[]}[], entities: string[], intents: string[],
 *            enough: boolean, why: string, terms: string[], keyTerms: string[], mode: string}}
 */
export function search(index, question, { prevEntities = [], qvec = null, mode = DEFAULT_MODE, denseWeight = DENSE_WEIGHT } = {}) {
  if (!index.vectors || !qvec || !MODES.includes(mode)) mode = "bm25";
  const q = String(question || "").trim();
  const intents = detectIntents(q);
  let entities = linkEntities(index, q);
  // only a real follow-up ("and on iOS?", "what about its ratings?") carries over the last question's games
  const followUp = /^(and|also|what about|how about|same for|then)\b|\b(it|its|it's|they|them|their|that game|this game|those|these)\b/i.test(q);
  const inherited = entities.length === 0 && prevEntities.length > 0 && followUp && q.split(/\s+/).length <= 10;
  if (inherited) entities = prevEntities.slice();
  const ex = expand(q);
  const meaningful = ex.base.filter((t) => !GENERIC.has(t));
  const base = meaningful.length ? meaningful : ex.base, extra = ex.extra;
  const keyTerms = [...new Set(contentTokens(q))];

  // BM25F
  const scores = new Map();
  const matched = new Map();
  // Named things are searched by their official name ("Japanese" -> "Japan"), weighted by how specific they are:
  // "Japan" (~140 cards) pulls harder than "App Store" (~1,100 cards).
  const entSpec = new Map(entities.map((e) => [e, Math.log(index.N / (1 + (index.byEntity.get(e)?.length || 0)))]));
  const maxSpec = Math.max(1e-9, ...entSpec.values());
  const nameTerms = new Map();
  for (const [e, w] of entSpec) for (const t of tokenize(index.entities[e]?.name || "")) nameTerms.set(t, Math.max(nameTerms.get(t) || 0, w / maxSpec));
  const plain = base.filter((t) => !nameTerms.has(t) && !entityWordSet(index, entities).has(t));
  const termW = [...plain.map((t) => [t, 1]), ...[...nameTerms], ...extra.map((t) => [t, 0.5])];
  for (const [t, w] of termW) {
    const p = index.postings.get(t);
    if (!p) continue;
    const id = idf(index, t) * w;
    for (let k = 0; k < p.length; k += 3) {
      const i = p[k];
      const tfT = p[k + 1] / (1 - B + B * (index.lenTitle[i] / index.avgT));
      const tfX = p[k + 2] / (1 - B + B * (index.lenText[i] / index.avgX));
      const tf = W_TITLE * tfT + W_TEXT * tfX;
      scores.set(i, (scores.get(i) || 0) + id * (tf / (K1 + tf)));
      if (w === 1) {
        if (!matched.has(i)) matched.set(i, new Set());
        matched.get(i).add(t);
      }
    }
  }
  const maxBm = Math.max(0, ...scores.values());

  // entity candidates
  // A specific entity (Japan: ~40 cards) counts more than a broad one (App Store: thousands).
  const entW = entSpec;
  const entTotal = [...entW.values()].reduce((a, b) => a + b, 0) || 1;
  const entHit = new Map();
  for (const e of entities) for (const i of index.byEntity.get(e) || []) entHit.set(i, (entHit.get(i) || 0) + entW.get(e));

  const cand = new Set([...scores.keys(), ...entHit.keys()]);
  let ranked = [];
  // one card's score from a text-match score s in [0, 1]: mixed with the entity match, times the intent prior
  const cardScore = (i, s) => {
    const c = index.chunks[i];
    // docs and model cards answer method and demographic questions about any game
    const general = (c.kind === "doc" || c.kind === "model") && (intents.includes("method") || intents.includes("demographic"));
    // several games can share a name ("Stack Ball" on three stores): any one of them is a full match
    const ent = general ? 1 : Math.min(1, (entHit.get(i) || 0) / Math.min(entTotal, maxSingle(entW)));
    const mix = entities.length ? 0.55 * s + 0.45 * ent : s;
    // short reviews win BM25 easily; without a named game they are rarely the best evidence
    const damp = c.kind === "review" && !entities.length ? 0.6 : 1;
    return mix * priorFor(c.kind, intents) * damp;
  };
  for (const i of cand) {
    ranked.push({ index: i, chunk: index.chunks[i], score: cardScore(i, maxBm > 0 ? (scores.get(i) || 0) / maxBm : 0), bm: scores.get(i) || 0, matched: [...(matched.get(i) || [])] });
  }
  ranked.sort((a, b) => b.score - a.score);

  if (mode === "hybrid" && inherited) mode = "bm25"; // the question's own words don't name its subject: nothing to embed
  if (mode !== "bm25") {
    const hit = (i, score) => ({ index: i, chunk: index.chunks[i], score, bm: scores.get(i) || 0, matched: [...(matched.get(i) || [])] });
    let dense = denseRank(index.vectors, qvec, mode === "dense" ? 4 * TOP_K : FUSE_DEPTH * 4);
    if (mode === "rrf_prior") {
      dense = dense.map((d) => {
        const c = index.chunks[d.i];
        return { ...d, cos: d.cos * priorFor(c.kind, intents) * (c.kind === "review" && !entities.length ? 0.6 : 1) };
      }).sort((a, b) => b.cos - a.cos);
    }
    if (mode === "hybrid") {
      // both lists rank the same cards: the named things' own cards and BM25's best join the dense list, so a card
      // only one list found still gets its similarity (else a strong BM25 match loses to cards both lists found)
      const pool = new Set(dense.map((d) => d.i));
      const sim = new Map(dense.map((d) => [d.i, d.cos]));
      for (const i of [...entHit.keys(), ...ranked.slice(0, FUSE_DEPTH).map((h) => h.index)]) {
        if (!pool.has(i)) { pool.add(i); sim.set(i, cosine(index.vectors, i, qvec)); }
      }
      const top = Math.max(1e-9, ...sim.values());
      dense = [...pool].map((i) => ({ i, cos: cardScore(i, Math.max(0, sim.get(i)) / top) })).sort((a, b) => b.cos - a.cos);
    }
    dense = dense.slice(0, mode === "dense" ? 4 * TOP_K : FUSE_DEPTH);
    if (mode === "dense") ranked = dense.map((d) => hit(d.i, d.cos));
    else {
      const fused = new Map();
      ranked.slice(0, FUSE_DEPTH).forEach((h, r) => fused.set(h.index, { ...h, score: 1 / (RRF_K + r + 1) }));
      dense.forEach((d, r) => {
        const h = fused.get(d.i) || hit(d.i, 0);
        h.score += denseWeight / (RRF_K + r + 1);
        fused.set(d.i, h);
      });
      ranked = [...fused.values()].sort((a, b) => b.score - a.score);
    }
  }

  // diversity caps
  const hits = [];
  const perKind = new Map();
  for (const h of ranked) {
    if (hits.length >= TOP_K) break;
    const k = h.chunk.kind;
    const same = `${k}|${(h.chunk.entities || [])[0] || h.chunk.title}`;
    if (k === "review" && (perKind.get("review") || 0) >= CAP_REVIEW) continue;
    if (k === "title" && (perKind.get("title") || 0) >= CAP_TITLE) continue;
    if ((perKind.get(same) || 0) >= CAP_SAME) continue;
    perKind.set(k, (perKind.get(k) || 0) + 1);
    perKind.set(same, (perKind.get(same) || 0) + 1);
    hits.push(h);
  }

  // evidence threshold: how much of the question's meaning does the best passage cover?
  // Words that only name a linked entity don't count: "capital of France" must still find "capital".
  const entityWords = new Set(entities.flatMap((k) => (index.entities[k]?.aliases || []).flatMap((a) => tokenize(a))));
  const rest = keyTerms.filter((t) => !entityWords.has(t) && !ASK_VERBS.has(t));
  const keyIdf = rest.map((t) => [t, index.postings.has(t) ? idf(index, t) : idf(index, "\u0000")]);
  const total = keyIdf.reduce((a, [, v]) => a + v, 0);
  let bestCover = 0, bestMissing = rest;
  for (const h of hits.slice(0, 8)) {
    const toks = coreTokenSet(h.chunk);
    const missing = keyIdf.filter(([t]) => !(toks.has(t) || synonymHit(t, toks)));
    const got = total - missing.reduce((a, [, v]) => a + v, 0);
    const cover = total ? got / total : 0;
    if (cover > bestCover) { bestCover = cover; bestMissing = missing.map(([t]) => t); }
  }
  // short questions must be covered completely: one missing word in three is usually the point
  const allowedMissing = rest.length <= 3 ? 0 : Math.floor(rest.length / 3);
  const unknown = rest.filter((t) => !index.postings.has(t));
  let enough, why;
  if (!q) { enough = false; why = "empty question"; }
  else if (!hits.length) { enough = false; why = "no passage matches any word of the question"; }
  else if (entities.length && !inherited && (!rest.length || bestCover >= 0.5)) {
    enough = true;
    why = "the question names something in the data" + (rest.length ? ` and the best passage covers ${Math.round(bestCover * 100)}% of the rest` : "");
  }
  else if (bestCover >= 0.6 && bestMissing.length <= allowedMissing) { enough = true; why = `best passage covers ${Math.round(bestCover * 100)}% of the question`; }
  else {
    enough = false;
    const miss = unknown.length ? unknown : bestMissing;
    why = miss.length ? `no passage mentions ${miss.join(", ")} together with the rest of the question` : "no passage covers the whole question";
  }

  return { hits, entities, intents, enough, why, terms: base, keyTerms, inherited, cover: bestCover, mode };
}

// synonyms looked up by stem, so "accurate" (stem "accurat") finds "accuracy"
const STEM_SYN = new Map();
for (const [w, syn] of Object.entries(SYNONYMS)) {
  const k = tokenize(w)[0] || w;
  STEM_SYN.set(k, [...new Set([...(STEM_SYN.get(k) || []), ...tokenize(syn)])]);
}

/** Does a set of tokens contain the term or one of its synonyms? */
export function synonymHit(t, toks) {
  if (toks.has(t)) return true;
  const syn = STEM_SYN.get(t);
  return syn ? syn.some((s) => toks.has(s)) : false;
}

function entityWordSet(index, entities) {
  return new Set(entities.flatMap((k) => (index.entities[k]?.aliases || []).flatMap((a) => tokenize(a))));
}

function maxSingle(entW) {
  // the weight a passage gets for matching the most specific *kind* of entity asked about:
  // entities of one type (all the "Stack Ball" games) count as one
  const byType = new Map();
  for (const [e, w] of entW) {
    const t = e.split(":")[0];
    byType.set(t, Math.max(byType.get(t) || 0, w));
  }
  return [...byType.values()].reduce((a, b) => a + b, 0) || 1;
}

// words that ask about opinions ("do players find X relaxing?", "what do they think about Y?", "is X worth
// playing?", "would players recommend X?"): a game's cards don't contain them, so the evidence gate does not
// require them. They still count for ranking.
const ASK_VERBS = new Set(tokenize("find finds feel feels think thinks talk talks mention mentions consider considers "
  + "worth worthwhile recommend recommends recommended enjoy enjoys good overrated underrated opinion opinions general overall"));

// tokens of a passage without the quoted store-description excerpt (marketing text is not evidence of coverage)
export function coreTokenSet(chunk) {
  if (!chunk.coreSet) {
    const text = chunk.kind === "game" ? chunk.text.replace(/Store description starts: ".*$/s, "") : chunk.text;
    chunk.coreSet = new Set(tokenize(chunk.title + " " + text));
  }
  return chunk.coreSet;
}

export function tokenSet(chunk) {
  if (!chunk.tokenSet) chunk.tokenSet = new Set(tokenize(chunk.title + " " + chunk.text));
  return chunk.tokenSet;
}

export function entityName(index, key) {
  return index.entities[key]?.name ?? key.split(":").slice(1).join(":");
}
