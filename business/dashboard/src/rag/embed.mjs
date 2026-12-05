// Embed every card of index.json for dense search: writes vectors/<name>.bin and vectors/<name>.json.
// Run after npm run rag (a new index needs new vectors; the agent falls back to BM25 until they match).
//   npm run embed                       the default model (all-MiniLM-L6-v2)
//   npm run embed -- multilingual       paraphrase-multilingual-MiniLM-L12-v2
// The model runs on this computer (no API, no key). The first run downloads it from Hugging Face (~25-120 MB).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildIndex } from "./search.js";
import { MODELS, DEFAULT_VECTORS, VECTORS_DIR, cardText, idsHash, loadEmbedder, quantize } from "./dense.js";

const BATCH = 32;
const name = process.argv[2] || DEFAULT_VECTORS;
if (!MODELS[name]) {
  console.error(`unknown model "${name}"; one of: ${Object.keys(MODELS).join(", ")}`);
  process.exit(1);
}
const index = buildIndex(JSON.parse(readFileSync(new URL("./index.json", import.meta.url), "utf8")));
const start = Date.now();
const embed = await loadEmbedder(MODELS[name]);
console.log(`${MODELS[name]} loaded in ${((Date.now() - start) / 1000).toFixed(1)} s; embedding ${index.N.toLocaleString("en-US")} cards…`);

const vectors = [];
for (let i = 0; i < index.N; i += BATCH) {
  vectors.push(...await embed(index.chunks.slice(i, i + BATCH).map(cardText)));
  if ((i / BATCH) % 50 === 0) process.stdout.write(`\r${i.toLocaleString("en-US")} / ${index.N.toLocaleString("en-US")}`);
}
const { q, scales } = quantize(vectors);
mkdirSync(VECTORS_DIR, { recursive: true });
writeFileSync(new URL(`${name}.bin`, VECTORS_DIR), Buffer.from(q.buffer));
writeFileSync(new URL(`${name}.json`, VECTORS_DIR), JSON.stringify({
  model: MODELS[name], dim: vectors[0].length, count: index.N, ids: idsHash(index.chunks),
  index: index.meta?.built, built: new Date().toISOString().slice(0, 10), scales: [...scales].map((s) => +s.toPrecision(6)),
}));
console.log(`\rwrote ${fileURLToPath(new URL(`${name}.bin`, VECTORS_DIR))}: ${index.N} x ${vectors[0].length} in ${((Date.now() - start) / 1000).toFixed(0)} s`);
