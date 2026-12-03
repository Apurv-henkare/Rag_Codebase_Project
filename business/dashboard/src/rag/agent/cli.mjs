// The agent as a command, for the GameStudio server: it starts this once per question.
//   node cli.mjs --check     prints {"available": true|false, "model": "..."}; never calls Gemini
//   node cli.mjs < {"q": "...", "history": [{q, answer}], "prevEntities": [...]}
//                            prints {"ok": true, ids, result, steps, ...} or {"ok": false, "error": code}
// The Gemini key is read here (GEMINI_API_KEY in the environment or the repo's .env) and never leaves the server.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildIndex } from "../search.js";
import { runAgent } from "./agent.js";
import { geminiClient, readSettings } from "./gemini.js";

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
  return { q, history, prevEntities };
}

export async function handle(input, { index, model, callModel }) {
  const clean = cleanInput(input, index);
  if (clean.error) return { ok: false, error: "bad_input", message: clean.error };
  try {
    const out = await runAgent(index, clean.q, { callModel, history: clean.history, prevEntities: clean.prevEntities });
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
  const index = buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8")));
  const callModel = geminiClient({ apiKey: settings.apiKey, model: settings.model });
  const out = await handle(input, { index, model: settings.model, callModel });
  process.stdout.write(JSON.stringify(out) + "\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
