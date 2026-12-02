// Checks every statement of an answer against the passages it cites, and sets the answer's label.
// The label comes from these checks, never from the model's own say-so.
import { linkEntities, tokenSet } from "./search.js";
import { contentTokens, norm } from "./text.js";

export const LABELS = {
  verified: "Verified",
  partial: "Partially verified",
  none: "No evidence",
};

const SCALE = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, millions: 1e6, b: 1e9, bn: 1e9, billion: 1e9, billions: 1e9 };
const NUM = /(?:(\$|us\$)\s?)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s?(%|percent\b|per cent\b|k\b|m\b|mn\b|b\b|bn\b|thousand\b|millions?\b|billions?\b|×|x\b))?/gi;
const APPROX = /\b(about|around|roughly|nearly|almost|approximately|approx\.?|over|more than|under|less than|close to|some|~)\s*\$?$/i;

/**
 * Numbers written in a text. Citation tags like [S3] are ignored.
 * @returns {{value: number, step: number, approx: boolean, pct: boolean, raw: string}[]}
 */
export function extractNumbers(text) {
  const s = String(text).replace(/\[S\d+\]/g, " ");
  const out = [];
  for (const m of s.matchAll(NUM)) {
    const before = s.slice(Math.max(0, m.index - 1), m.index);
    if (/[A-Za-z]/.test(before)) continue; // part of a word like "3D" names or "S3"
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 1);
    if (/[A-Za-z]/.test(after) && !m[4]) continue; // "3d", "2nd"
    const intPart = m[2].replace(/,/g, "");
    const dec = m[3] || "";
    let value = Number(intPart + (dec ? "." + dec : ""));
    let step = dec ? Math.pow(10, -dec.length) : 1;
    const unit = (m[4] || "").toLowerCase();
    const pct = unit === "%" || unit.startsWith("percent") || unit.startsWith("per cent");
    const mul = SCALE[unit] || 1;
    value *= mul; step *= mul;
    const approx = APPROX.test(s.slice(Math.max(0, m.index - 20), m.index));
    if (approx && !dec) { // "about 700" is rounded to the hundreds
      const zeros = (intPart.match(/0+$/) || [""])[0].length;
      step = Math.max(step, Math.pow(10, Math.min(zeros, intPart.length - 1)) * mul);
    }
    out.push({ value, step, approx, pct, raw: m[0].trim() });
  }
  return out;
}

function matchesNumber(n, sourceNums) {
  const tol = n.approx ? Math.max(n.step / 2, Math.abs(n.value) * 0.06) : n.step / 2 + 1e-9;
  return sourceNums.some((u) => {
    if (Math.abs(u.value - n.value) <= tol) return true;
    // a share written as 0.34 in one place and 34% in another
    if (n.pct && !u.pct && u.value <= 1 && Math.abs(u.value * 100 - n.value) <= tol) return true;
    return false;
  });
}

// numbers a sentence can use without a source: small counts ("top 3", "two"), handled leniently
function isSoft(n) {
  return !n.pct && n.step === 1 && n.value >= 0 && n.value <= 10;
}

/**
 * Check one statement against the passages it cites.
 * @param {{text: string, sources: string[]}} claim
 * @param {Map<string, object>} byId  source id ("S1") -> retrieval hit {chunk}
 */
export function checkClaim(claim, byId, index) {
  const text = String(claim?.text || "").trim();
  const ids = Array.isArray(claim?.sources) ? claim.sources.map((x) => String(x).trim().replace(/^\[|\]$/g, "")) : [];
  const cited = ids.map((id) => byId.get(id)).filter(Boolean);
  const checks = { cited: cited.length, badIds: ids.filter((id) => !byId.has(id)), numbers: [], names: [], overlap: 0 };
  if (!text) return { text, sources: [], status: "unbacked", checks, reason: "empty statement" };
  if (!cited.length) return { text, sources: ids, status: "unbacked", checks, reason: "cites no passage that exists" };

  const srcText = cited.map((h) => h.chunk.title + " " + h.chunk.text).join(" \n ");
  const srcNums = extractNumbers(srcText);
  for (const n of extractNumbers(text)) {
    const ok = matchesNumber(n, srcNums) || isSoft(n);
    checks.numbers.push({ raw: n.raw, ok });
  }
  const srcNorm = " " + norm(srcText) + " ";
  const srcEntities = new Set(cited.flatMap((h) => h.chunk.entities || []));
  for (const key of index ? linkEntities(index, text) : []) {
    const e = index.entities[key];
    const ok = srcEntities.has(key) || e.aliases.some((a) => srcNorm.includes(" " + a + " "));
    checks.names.push({ name: e.name, ok });
  }
  // names that don't resolve to one entity but share an alias with a cited entity count once
  const words = [...new Set(contentTokens(text))];
  const have = new Set();
  for (const h of cited) for (const t of tokenSet(h.chunk)) have.add(t);
  const hit = words.filter((w) => have.has(w)).length;
  checks.overlap = words.length ? hit / words.length : 1;
  checks.missingWords = words.filter((w) => !have.has(w));

  const badNum = checks.numbers.filter((x) => !x.ok);
  const badName = groupNames(checks.names);
  let status, reason;
  if (badNum.length) { status = "unbacked"; reason = `number not in the cited passages: ${badNum.map((x) => x.raw).join(", ")}`; }
  else if (badName.length) { status = "unbacked"; reason = `name not in the cited passages: ${badName.join(", ")}`; }
  else if (checks.overlap < 0.25) { status = "unbacked"; reason = "the cited passages don't talk about this"; }
  else if (checks.overlap < 0.5) { status = "partial"; reason = "only part of the wording is in the cited passages"; }
  else { status = "backed"; reason = "numbers, names and wording found in the cited passages"; }
  return { text, sources: ids.filter((id) => byId.has(id)), status, checks, reason };
}

// several entities can share a name (one game on three stores); a name passes if any of them passes
function groupNames(names) {
  const by = new Map();
  for (const n of names) by.set(n.name.toLowerCase(), (by.get(n.name.toLowerCase()) || false) || n.ok);
  return [...by].filter(([, ok]) => !ok).map(([n]) => n);
}

/**
 * Turn a reply ({answerable, claims, gaps, followups}) into a checked answer.
 * @returns {{label: "verified"|"partial"|"none", claims, removed, gaps, followups, note}}
 */
export function verifyAnswer(reply, hits, retrieval, index) {
  const byId = new Map(hits.map((h, i) => [`S${i + 1}`, h]));
  const gaps = Array.isArray(reply?.gaps) ? reply.gaps.map(String).filter((g) => g.trim()) : [];
  const followups = Array.isArray(reply?.followups) ? reply.followups.map(String).filter(Boolean).slice(0, 3) : [];
  const rawClaims = Array.isArray(reply?.claims) ? reply.claims.filter((c) => c && typeof c === "object") : [];
  const checked = rawClaims.map((c) => checkClaim(c, byId, index));
  const kept = checked.filter((c) => c.status !== "unbacked");
  const removed = checked.filter((c) => c.status === "unbacked");
  const backed = kept.filter((c) => c.status === "backed");

  if (!retrieval?.enough) {
    return { label: "none", claims: [], removed: [], gaps, followups, note: `Nothing in the data answers this: ${retrieval?.why || "no passage matched"}.`, why: [] };
  }
  if (!reply || typeof reply !== "object" || reply.answerable === false) {
    // the passages may say why the data can't answer (e.g. "no public source gives age")
    return { label: "none", claims: [], removed: [], gaps, followups, note: "The data doesn't answer this question.", why: kept };
  }
  if (!backed.length) {
    return { label: "none", claims: [], removed: checked, gaps, followups, note: "No statement could be backed by the data, so no answer is shown.", why: [] };
  }
  const label = backed.length === kept.length && !removed.length && !gaps.length ? "verified" : "partial";
  return { label, claims: kept, removed, gaps, followups, note: null, why: [] };
}
