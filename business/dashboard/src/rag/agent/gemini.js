// A small Gemini client for the agent (runs in Node, on the GameStudio server). Only the server holds the key.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const DEFAULT_MODEL = "gemini-3.1-flash-lite"; // the model the repo's codebase RAG uses (config.py)
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const RETRY = new Set([429, 500, 502, 503, 504]);
// where the key may be: the repo's .env (the one config.py reads), then business/.env; both are git-ignored
export const ENV_FILES = [
  fileURLToPath(new URL("../../../../../.env", import.meta.url)),
  fileURLToPath(new URL("../../../../.env", import.meta.url)),
];

export class ModelError extends Error {
  constructor(code, message, status) {
    super(message || code);
    this.code = code;
    this.status = status;
  }
}

/** GEMINI_API_KEY and GEMINI_MODEL from the environment, else from the first .env file that sets them. */
export function readSettings({ env = process.env, files = ENV_FILES } = {}) {
  const fromFile = {};
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?(GEMINI_API_KEY|GEMINI_MODEL)\s*=\s*(.*?)\s*$/);
      if (m && !(m[1] in fromFile)) fromFile[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
  return {
    apiKey: env.GEMINI_API_KEY || fromFile.GEMINI_API_KEY || null,
    model: env.GEMINI_MODEL || fromFile.GEMINI_MODEL || DEFAULT_MODEL,
  };
}

/**
 * @returns {(body: object, opts?: {signal?: AbortSignal}) => Promise<{content, finishReason, usage: {in, out}}>}
 *          throws ModelError with code no_key | bad_key | bad_request | rate_limited | upstream_error | timeout | cancelled | blocked
 */
export function geminiClient({ apiKey, model = DEFAULT_MODEL, fetchImpl = globalThis.fetch, timeoutMs = 60000, retries = 2,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  return async function callModel(body, { signal } = {}) {
    if (!apiKey) throw new ModelError("no_key", "GEMINI_API_KEY is not set");
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw new ModelError("cancelled");
      const timer = AbortSignal.timeout(timeoutMs);
      const both = signal ? AbortSignal.any([signal, timer]) : timer;
      let res;
      try {
        res = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify(body),
          signal: both,
        });
      } catch (e) {
        if (signal?.aborted) throw new ModelError("cancelled");
        const code = timer.aborted ? "timeout" : "upstream_error";
        if (attempt < retries) { await sleep(1500 * 2 ** attempt); continue; }
        throw new ModelError(code, e?.message);
      }
      if (res.ok) {
        const data = await res.json();
        const cand = data.candidates?.[0];
        if (!cand?.content?.parts?.length) {
          throw new ModelError("blocked", data.promptFeedback?.blockReason || cand?.finishReason || "empty reply");
        }
        const u = data.usageMetadata || {};
        return { content: cand.content, finishReason: cand.finishReason, usage: { in: u.promptTokenCount || 0, out: u.candidatesTokenCount || 0 } };
      }
      let message = "";
      try { message = (await res.json())?.error?.message || ""; } catch {}
      if (RETRY.has(res.status) && attempt < retries) {
        const after = Number(res.headers?.get?.("retry-after"));
        await sleep(Number.isFinite(after) && after > 0 ? Math.min(after, 20) * 1000 : 1500 * 2 ** attempt);
        continue;
      }
      const code = res.status === 429 ? "rate_limited" : res.status === 401 || res.status === 403 ? "bad_key"
        : res.status >= 400 && res.status < 500 ? "bad_request" : "upstream_error";
      throw new ModelError(code, message || `HTTP ${res.status}`, res.status);
    }
  };
}
