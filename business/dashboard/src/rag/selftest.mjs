// Self-test for "Ask the data": run with  node src/rag/selftest.mjs   (from dashboard/)
// Checks retrieval on golden questions, the out-of-scope refusals, the statement checker and the search-only answer.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildIndex, search } from "./search.js";
import { checkClaim, extractNumbers, verifyAnswer } from "./verify.js";
import { extractiveAnswer } from "./extractive.js";
import { buildPrompt } from "./prompt.js";
import { tokenize } from "./text.js";

const here = dirname(fileURLToPath(import.meta.url));
const verbose = process.argv.includes("-v");
const index = buildIndex(JSON.parse(readFileSync(join(here, "index.json"), "utf8")));
let pass = 0, fail = 0;
const ok = (name, cond, info = "") => {
  if (cond) pass++;
  else { fail++; console.log("FAIL", name, info); }
};

// ---------- retrieval: [question, test(hits) -> bool, what we expect] ----------
const has = (pred) => (r) => r.hits.some((h) => pred(h.chunk));
const kindOf = (k, title) => has((c) => c.kind === k && (!title || c.title.toLowerCase().includes(title.toLowerCase())));
const GOLD = [
  ["What do players complain about in Stack Ball 3D?", kindOf("game_themes", "stack ball 3d")],
  ["What do players hate about Helix Jump?", kindOf("game_themes", "helix jump")],
  ["What do players love about Geometry Dash?", kindOf("game_themes", "geometry dash")],
  ["Which countries rate Helix Jump highest?", kindOf("country", "helix jump")],
  ["How many copies has Zuma sold?", kindOf("figure", "zuma")],
  ["Is the revenue for Bounce known?", kindOf("catalogue", "bounce")],
  ["Who made Bounce Tales?", kindOf("catalogue", "bounce tales")],
  ["When was Geometry Dash most searched for?", kindOf("trend", "geometry dash")],
  ["How popular is Peggle on Google search over time?", kindOf("trend", "peggle")],
  ["How accurate is the sentiment model?", kindOf("model", "sentiment")],
  ["How was the review data collected?", kindOf("doc")],
  ["Are the revenue numbers real?", has((c) => c.kind === "doc" && /money|revenue/i.test(c.title + c.text))],
  ["What is the most common complaint in ball games?", has((c) => c.kind === "theme" && /Too many ads/.test(c.text))],
  ["Do players complain about ads?", has((c) => /too many ads|forced to watch ads/i.test(c.title))],
  ["What do players say about levels?", has((c) => /levels/i.test(c.title))],
  ["Which ball games are most played in India?", kindOf("country", "india")],
  ["What languages do Geometry Dash Lite players review in?", kindOf("language", "geometry dash")],
  ["How many ratings does Helix Jump have?", kindOf("game", "helix jump")],
  ["Is Going Balls free?", kindOf("game", "going balls")],
  ["Does Going Balls have ads?", kindOf("game", "going balls")],
  ["What do rolling ball game reviews complain about?", has((c) => c.kind === "group_themes" && /rolling ball/i.test(c.title))],
  ["What do Steam players talk about?", has((c) => c.kind === "group_themes" && /steam/i.test(c.title))],
  ["Which store features go with better ratings?", has((c) => c.kind === "model")],
  ["How often do stars and review text disagree?", kindOf("model", "disagree")],
  ["What Nokia-era ball games are there?", has((c) => c.kind === "title" || /nokia/i.test(c.text))],
  ["What did Japanese App Store reviewers complain about?", has((c) => c.kind === "group_themes" && /japan/i.test(c.title))],
  ["How much did Rock of Ages earn?", has((c) => /rock of ages/i.test(c.title))],
];
for (const [q, test] of GOLD) {
  const r = search(index, q);
  const good = r.enough && test(r);
  ok(`retrieve: ${q}`, good, `enough=${r.enough} (${r.why}) top=${r.hits.slice(0, 5).map((h) => h.chunk.id).join(" | ")}`);
  if (verbose) console.log(q, "\n   ", r.intents.join(","), r.entities.slice(0, 4).join(","), "\n   ", r.hits.slice(0, 6).map((h) => `${h.chunk.kind}:${h.chunk.title} ${h.score.toFixed(2)}`).join("\n    "));
}

// ---------- out of scope: must give no evidence ----------
const OUT = [
  "Who won the 2022 World Cup?",
  "What is GTA V's revenue?",
  "What is the capital of France?",
  "How do I bake sourdough bread?",
  "What is the stock price of Apple?",
];
for (const q of OUT) {
  const r = search(index, q);
  const reply = extractiveAnswer(q, r, index);
  const v = verifyAnswer(reply, r.hits, r, index);
  ok(`out of scope: ${q}`, v.label === "none", `label=${v.label} enough=${r.enough} (${r.why}) top=${r.hits.slice(0, 3).map((h) => h.chunk.title).join(" | ")}`);
}
{ // known gap: no ages in the data
  const q = "How old are Bounce players?";
  const r = search(index, q);
  const v = verifyAnswer(extractiveAnswer(q, r, index), r.hits, r, index);
  ok("no ages: " + q, v.label === "none", `label=${v.label} claims=${JSON.stringify(v.claims.map((c) => c.text))}`);
}

// ---------- tokenising ----------
ok("tokenize accents + emoji", JSON.stringify(tokenize("Qué jóvenes 🎮 1,512,377 ratings")) === JSON.stringify(["que", "joven", "1512377", "rat"]), JSON.stringify(tokenize("Qué jóvenes 🎮 1,512,377 ratings")));
ok("search empty question", search(index, "   ").enough === false);

// ---------- numbers ----------
const val = (s) => extractNumbers(s).map((n) => n.value);
ok("1.2 million", val("about 1.2 million players")[0] === 1200000);
ok("1,512,377", val("1,512,377 ratings")[0] === 1512377);
ok("percent", extractNumbers("75.1% negative")[0].pct === true);
ok("3D is not a number", val("Stack Ball 3D is fun").length === 0);
ok("[S3] is not a number", val("Ads are the top complaint [S3].").length === 0);

// ---------- statement checks ----------
const r1 = search(index, "What do players complain about in Stack Ball 3D?");
const byId = new Map(r1.hits.map((h, i) => [`S${i + 1}`, h]));
const s1 = r1.hits.findIndex((h) => h.chunk.kind === "game_themes" && /stack ball 3d/i.test(h.chunk.title)) + 1;
const src = r1.hits[s1 - 1].chunk.text;
const realNum = (src.match(/Too many ads: ([\d,]+) mentions/) || [])[1];
ok("found a real number to test with", !!realNum, src.slice(0, 200));
const good = checkClaim({ text: `Players of Stack Ball 3D mention too many ads ${realNum} times.`, sources: [`S${s1}`] }, byId, index);
ok("real number is backed", good.status === "backed", JSON.stringify(good));
const fake = checkClaim({ text: "Players of Stack Ball 3D mention too many ads 9,999 times.", sources: [`S${s1}`] }, byId, index);
ok("made-up number is unbacked", fake.status === "unbacked", JSON.stringify(fake.reason));
const badId = checkClaim({ text: "Players hate the ads.", sources: ["S99"] }, byId, index);
ok("unknown source id is unbacked", badId.status === "unbacked");
const wrongGame = checkClaim({ text: "Players of Helix Jump complain about too many ads.", sources: [`S${s1}`] }, byId, index);
ok("wrong game name is unbacked", wrongGame.status === "unbacked", JSON.stringify(wrongGame.reason));
const approx = checkClaim({ text: `About ${Math.round(Number(realNum.replace(/,/g, "")) / 100) * 100} reviews mention too many ads in Stack Ball 3D.`, sources: [`S${s1}`] }, byId, index);
ok("'about' rounded number is backed", approx.status === "backed", JSON.stringify(approx));
const pct = src.match(/Too many ads: [\d,]+ mentions, [\d.]+% positive, ([\d.]+)% negative/);
if (pct) {
  const rounded = Math.round(Number(pct[1]));
  const p = checkClaim({ text: `In Stack Ball 3D, ${rounded}% of too many ads mentions are negative.`, sources: [`S${s1}`] }, byId, index);
  ok("rounded percent is backed", p.status === "backed", JSON.stringify(p));
}

// ---------- answer labels ----------
const claimOk = { text: `Players of Stack Ball 3D mention too many ads ${realNum} times.`, sources: [`S${s1}`] };
ok("all backed -> verified", verifyAnswer({ answerable: true, claims: [claimOk], gaps: [] }, r1.hits, r1, index).label === "verified");
ok("backed + gap -> partial", verifyAnswer({ answerable: true, claims: [claimOk], gaps: ["age of players"] }, r1.hits, r1, index).label === "partial");
const mixed = verifyAnswer({ answerable: true, claims: [claimOk, { text: "Stack Ball 3D made $9,999,999 in 2024.", sources: [`S${s1}`] }] }, r1.hits, r1, index);
ok("backed + made-up -> partial, made-up removed", mixed.label === "partial" && mixed.removed.length === 1 && mixed.claims.length === 1);
ok("answerable false -> none", verifyAnswer({ answerable: false, claims: [] }, r1.hits, r1, index).label === "none");
ok("garbage reply -> none", verifyAnswer("not json", r1.hits, r1, index).label === "none");
ok("claims not an array -> none", verifyAnswer({ answerable: true, claims: "x" }, r1.hits, r1, index).label === "none");
ok("only made-up -> none", verifyAnswer({ answerable: true, claims: [{ text: "Stack Ball 3D sold 77,777,777 copies.", sources: [`S${s1}`] }] }, r1.hits, r1, index).label === "none");

// ---------- search-only answers ----------
for (const q of ["Is Zuma's revenue known?", "What do players complain about in Stack Ball 3D?", "How accurate is the sentiment model?", "How many copies has Zuma sold?"]) {
  const r = search(index, q);
  const v = verifyAnswer(extractiveAnswer(q, r, index), r.hits, r, index);
  ok(`search-only answers: ${q}`, v.label !== "none" && v.claims.every((c) => c.status === "backed"), `label=${v.label} ${JSON.stringify(v.claims.map((c) => [c.status, c.text]))}`);
  if (verbose) console.log(q, v.label, v.claims.map((c) => c.text));
}

// ---------- prompt ----------
const prompt = buildPrompt("What do players complain about in Stack Ball 3D?", r1.hits, [{ q: "hi", answer: "x" }]);
ok("prompt names S1 and the rules", prompt.includes("[S1]") && prompt.includes("Use ONLY the numbered passages"));
ok("prompt under 256 KiB", new TextEncoder().encode(prompt).length < 262144);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
