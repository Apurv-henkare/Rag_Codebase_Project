// Text helpers shared by search, checking and the search-only answer.

const STOP = new Set(
  ("a an and are as at be been being but by can could did do does doing for from had has have how i if in into is it its " +
    "me my of on or our so than that the their them then there these they this those to was we were what when where which " +
    "who whom why will with would you your about tell show give list any some all most more much many very also just " +
    "s t don isn aren didn doesn wasn")
    .split(" "),
);

/** Same as norm() in scripts/rag_index.py: lowercase, no apostrophes, other symbols -> space. */
export function norm(s) {
  return String(s)
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^0-9a-zÀ-ɏ]+/g, " ")
    .trim();
}

/** A light English stemmer: enough to match "complaints" with "complaint", "rated" with "rate". */
export function stem(w) {
  if (w.length <= 3 || /\d/.test(w)) return w;
  const s = strip(w);
  return s.length > 3 && s.endsWith("e") ? s.slice(0, -1) : s;
}

function strip(w) {
  return suffix(plural(w));
}

function plural(w) {
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("sses")) return w.slice(0, -2);
  if (/(ch|sh|x|z)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && w.length > 3) return w.slice(0, -1);
  return w;
}

function suffix(w) {
  if (w.endsWith("ing") && w.length > 5) return undouble(w.slice(0, -3));
  if (w.endsWith("ed") && w.length > 4) return undouble(w.slice(0, -2));
  if (w.endsWith("ers") && w.length > 5) return w.slice(0, -3);
  if (w.endsWith("er") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("ly") && w.length > 4) return w.slice(0, -2);
  return w;
}

function undouble(w) {
  return /([bdfgmnprt])\1$/.test(w) ? w.slice(0, -1) : w;
}

const WORD = /[\p{L}\p{N}]+(?:\.\d+)?/gu;

/** Raw lowercase words without accents (letters and digits of any script); 1,234 -> 1234, keeps 4.59. */
export function words(s) {
  const plain = String(s)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/(\d),(?=\d{3})/g, "$1");
  return plain.match(WORD) || [];
}

/** Search tokens: words minus stop words, stemmed. */
export function tokenize(s) {
  const out = [];
  for (const w of words(s)) {
    if (STOP.has(w)) continue;
    out.push(stem(w));
  }
  return out;
}

// words so common in this corpus that they carry no meaning on their own
const GENERIC_WORDS = ["game", "games", "ball", "balls", "player", "players", "play", "review", "reviews", "data", "say", "says", "said", "people", "thing", "things", "like", "know", "known",
  // ranking and question words: they ask for an order, the passages don't contain them
  "common", "main", "top", "biggest", "big", "frequent", "often", "usual", "usually", "typical", "overall", "kind", "kinds", "type", "types", "number", "get", "got", "does", "have"];
export const GENERIC = new Set(GENERIC_WORDS.map(stem));

/** Tokens that carry meaning in a question or statement (no numbers, no generic words). */
export function contentTokens(s) {
  return tokenize(s).filter((t) => t.length >= 3 && !/^\d/.test(t) && !GENERIC.has(t));
}

/** Split text into sentences without breaking numbers like 4.59. */
export function sentences(text) {
  return String(text)
    .split(/(?<=[.!?])\s+(?=["“A-Z0-9])/u)
    .map((s) => s.trim())
    .filter(Boolean);
}
