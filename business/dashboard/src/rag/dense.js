// Dense search for "Ask the data" (Node only: the GameStudio server's agent and the evals; the browser page keeps BM25).
// Every card is embedded once by embed.mjs with a small local model (no API, no key); a question is embedded with
// the same model when it is asked, and search.js ranks cards by cosine similarity next to BM25 (hybrid search).
// The vectors are stored as int8 with one scale per card (4.5 MB instead of 18 MB): cosine changes by about 0.001.
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";

export const MODELS = {
  minilm: "Xenova/all-MiniLM-L6-v2",                              // English, 384 numbers, the developer side's model
  multilingual: "Xenova/paraphrase-multilingual-MiniLM-L12-v2",   // 50+ languages, 384 numbers, the HPC theme model
};
export const DEFAULT_VECTORS = "minilm";
export const VECTORS_DIR = new URL("./vectors/", import.meta.url);
const MAX_CHARS = 1200; // the models read at most 128-256 tokens; the title and the start of the text carry the meaning

/** The text embedded for a card: its title, then its text, without the quoted store description. */
export function cardText(c) {
  const text = c.kind === "game" ? c.text.replace(/Store description starts: ".*$/s, "") : c.text;
  return `${c.title}. ${text}`.slice(0, MAX_CHARS);
}

/** A fingerprint of the index's card ids, so vectors built for another index are never used. */
export function idsHash(chunks) {
  return createHash("sha1").update(chunks.map((c) => c.id).join("\n")).digest("hex").slice(0, 16);
}

/** An async function: texts -> Float32Array[] (unit length). Loads the model once (downloaded on first use). */
export async function loadEmbedder(model = MODELS[DEFAULT_VECTORS]) {
  const { pipeline } = await import("@huggingface/transformers");
  const extract = await pipeline("feature-extraction", model, { dtype: "fp32" });
  return async function embed(texts) {
    const list = Array.isArray(texts) ? texts : [texts];
    const out = await extract(list, { pooling: "mean", normalize: true });
    const dim = out.dims[1];
    return list.map((_, i) => out.data.slice(i * dim, (i + 1) * dim));
  };
}

/** Float32Array[] -> {q: Int8Array, scales: Float32Array}: each vector divided by its own largest value / 127. */
export function quantize(vectors) {
  const dim = vectors[0].length;
  const q = new Int8Array(vectors.length * dim);
  const scales = new Float32Array(vectors.length);
  vectors.forEach((v, i) => {
    let max = 0;
    for (const x of v) max = Math.max(max, Math.abs(x));
    const s = max > 0 ? max / 127 : 1;
    scales[i] = s;
    for (let j = 0; j < dim; j++) q[i * dim + j] = Math.round(v[j] / s);
  });
  return { q, scales };
}

/**
 * The saved vectors for this index, or {error}: "missing" (run npm run embed) or "stale" (the index changed since).
 * @returns {{name, model, dim, count, q: Int8Array, scales: Float32Array} | {error: string}}
 */
export function loadVectors(index, name = DEFAULT_VECTORS, dir = VECTORS_DIR) {
  const meta = new URL(`${name}.json`, dir), bin = new URL(`${name}.bin`, dir);
  if (!existsSync(meta) || !existsSync(bin)) return { error: "missing" };
  const info = JSON.parse(readFileSync(meta, "utf8"));
  if (info.count !== index.N || info.ids !== idsHash(index.chunks)) return { error: "stale" };
  const buf = readFileSync(bin);
  return {
    name, model: info.model, dim: info.dim, count: info.count,
    q: new Int8Array(buf.buffer, buf.byteOffset, info.count * info.dim),
    scales: Float32Array.from(info.scales),
  };
}
