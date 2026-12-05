// The agent as a command, for the GameStudio server: it starts this once per question.
//   node cli.mjs --check     prints {"available": true|false, "model": "..."}; never calls Gemini
//   node cli.mjs < {"q": "...", "history": [{q, answer}], "prevEntities": [...], "prevIds": [...]}
//                            prints {"ok": true, type, plan, ids, result, sources, steps, ...} or {"ok": false, "error": code}
// Each question is classified first (answer | show_sources | out_of_scope, business/ask/plan.py), then handled by
// ask.js with hybrid search (BM25 + dense vectors when vectors/ matches index.json; otherwise BM25 alone).
// The Gemini key is read here (GEMINI_API_KEY in the environment or the repo's .env) and never leaves the server.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { attachVectors, buildIndex } from "../search.js";
import { loadEmbedder, loadVectors } from "../dense.js";
import { askQuestion } from "./ask.js";
import { geminiClient, readSettings } from "./gemini.js";
import { startHelper } from "./pyhelper.js";

const MAX_Q = 400;

/** The question, the last two turns as plain text, and only entity names the index knows. */
export function cleanInput(input, index) {
  const q = typeof input?.q === "string" ? input.q.trim() : "";
  if (!q) return { error: "question is empty" };
  if (q.length > MAX_Q) return { error: `question is longer than ${MAX_Q} characters` };
  const history = (Array.isArray(input.history) ? input.history : [])
    .filter((t) => t && typeof t === "object" && typeof t.q === "string")
    .slice(-2)
    .map((t) => ({ q: t.q.slice(0, MAX_Q), answer: typeof t.answer === "string" ? t.answer.slice(0, 2000) : "" }));
  const prevEntities = (Array.isArray(input.prevEntities) ? input.prevEntities : [])
    .filter((e) => typeof e === "string" && Object.hasOwn(index.entities, e))
    .slice(0, 20);
  // the cards the previous answer cited, for "where does that come from?": only ids the index has
  const known = index.byId || (index.byId = new Map(index.chunks.map((c) => [c.id, c])));
  const prevIds = [...new Set((Array.isArray(input.prevIds) ? input.prevIds : []).filter((id) => typeof id === "string" && known.has(id)))]
    .slice(0, 12);
  return { q, history, prevEntities, prevIds };
}

export async function handle(input, { index, model, callModel, embed = null, helper = null }) {
  const clean = cleanInput(input, index);
  if (clean.error) return { ok: false, error: "bad_input", message: clean.error };
  try {
    const out = await askQuestion(index, clean, { callModel, embed, helper });
    const { hits, ...rest } = out;
    return { ok: true, model, ids: hits.map((h) => h.chunk.id), ...rest };
  } catch (e) {
    if (e?.code) return { ok: false, error: e.code };
    console.error(e);
    return { ok: false, error: "agent_failed" };
  }
}

async function main() {
  const settings = readSettings();
  if (process.argv.includes("--check")) {
    process.stdout.write(JSON.stringify({ available: Boolean(settings.apiKey), model: settings.model }) + "\n");
    return;
  }
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    process.stdout.write(JSON.stringify({ ok: false, error: "bad_input", message: "not JSON" }) + "\n");
    return;
  }
  const helper = startHelper(); // Python starts while the index and the embedding model load
  const index = buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8")));
  const vectors = loadVectors(index);
  attachVectors(index, vectors);
  const embed = vectors.error ? null : await loadEmbedder(vectors.model).then((e) => async (t) => (await e(t))[0]).catch(() => null);
  const callModel = geminiClient({ apiKey: settings.apiKey, model: settings.model });
  try {
    const out = await handle(input, { index, model: settings.model, callModel, embed, helper });
    process.stdout.write(JSON.stringify(out) + "\n");
  } finally {
    helper.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
