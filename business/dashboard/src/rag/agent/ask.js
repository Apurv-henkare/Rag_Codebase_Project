// One question, start to end, for the GameStudio server (cli.mjs) and the evals (eval/golden_run.mjs):
//   1. classify it with the Pydantic QuestionPlan (business/ask/plan.py): answer | show_sources | out_of_scope
//   2. answer        -> the Gemini agent (agent.js) with hybrid search; its answer is checked by verify.js. If it is
//                       not Verified, it is written again from BM25's passages and the better-checked one is kept
//      show_sources  -> hybrid search for what to show (or the previous answer's cards), then the exact rows
//                       those cards come from, read from the files on disk by business/ask/sources.py (no AI)
//      out_of_scope  -> refused without calling the agent, unless the search says the data does cover it
// Without the Python helper every question is "answer", as before.
import { search } from "../search.js";
import { verifyAnswer } from "../verify.js";
import { runAgent } from "./agent.js";

export const SHOW_N = 3; // cards whose rows a show_sources question gets
// words about the request rather than its subject ("the source of the Zuma figure"): they would fail the evidence
// gate (no card says "source") and pull method notes to the top, so they are left out of the search
const REQUEST_WORDS = /\b(sources?|origins?|provenance|files?|csv|rows?|records?|raw|data|entry|entries|behind|where|comes?|from)\b/gi;
export const subjectOf = (text) => text.replace(REQUEST_WORDS, " ").replace(/\s+/g, " ").trim();

function publicPlan(reply) {
  if (!reply?.plan) return { question_type: "answer", by: "unavailable", ...(reply?.error ? { error: reply.error } : {}) };
  return { ...reply.plan, by: reply.by, ...(reply.error ? { error: reply.error } : {}) };
}

/**
 * @param {object} index  buildIndex() output (with attachVectors() for hybrid search)
 * @param {{q, history, prevEntities, prevIds}} input  already cleaned (cli.mjs cleanInput)
 * @param {{callModel, embed?, helper?, mode?, signal?, secondTry?}} deps  secondTry: false answers once (as before)
 */
export async function askQuestion(index, input, { callModel, embed = null, helper = null, mode, signal, secondTry = true } = {}) {
  const { q, history = [], prevEntities = [], prevIds = [] } = input;
  const planCall = helper ? helper.classify(q, history).catch((e) => ({ error: e?.code || "helper_failed" })) : Promise.resolve(null);
  const qvec = embed ? await embed(q) : null;
  const planReply = await planCall;
  const plan = publicPlan(planReply);
  const planCalls = planReply?.calls || 0;

  if (plan.question_type === "show_sources") {
    const shown = await showSources(index, { q, plan, prevEntities, prevIds, qvec, embed, helper, mode });
    return { ...shown, type: "show_sources", plan, usage: { calls: planCalls, in: 0, out: 0 } };
  }

  if (plan.question_type === "out_of_scope") {
    const first = search(index, q, { prevEntities, qvec, mode });
    if (!first.enough) {
      const result = verifyAnswer({ answerable: false, claims: [] }, [], { enough: false, why: "the question is not about this project's data" }, index);
      return { type: "out_of_scope", plan, hits: [], result, steps: [{ tool: "classify", type: "out_of_scope" }],
        entities: first.entities, terms: first.terms, enough: false, usage: { calls: planCalls, in: 0, out: 0 }, stopped: null, search: first.mode };
    }
    // the classifier says off-topic but the search finds this data: let the agent decide (it refuses on its own)
  }

  const out = await runAgent(index, q, { callModel, history, prevEntities, embed, mode, signal });
  const best = secondTry ? await betterOfTwo(index, q, out, { callModel, history, prevEntities, signal }) : { ...out, tries: [] };
  return { ...best, type: "answer", plan, usage: { ...best.usage, calls: best.usage.calls + planCalls } };
}

const LABEL_RANK = { verified: 2, partial: 1, none: 0 };

/**
 * Better of two: an answer from hybrid search that the checker did not fully verify is written again from BM25's
 * passages, and the one the checker rates higher is kept (a tie keeps the hybrid one). The two searches order the
 * passages differently and Gemini fails on different questions with each. The checker's label needs no answer key,
 * so this works on new questions. Each answer keeps its own passages, so its S1, S2… still point at the right cards.
 */
async function betterOfTwo(index, q, first, { callModel, history, prevEntities, signal }) {
  if (first.search !== "hybrid" || first.result?.label === "verified" || signal?.aborted) return { ...first, tries: [] };
  let second;
  try {
    second = await runAgent(index, q, { callModel, history, prevEntities, mode: "bm25", signal });
  } catch {
    return { ...first, tries: [{ search: "bm25", label: "failed" }] }; // keep the answer we have
  }
  const keepSecond = LABEL_RANK[second.result.label] > LABEL_RANK[first.result.label];
  const chosen = keepSecond ? second : first;
  const usage = { calls: first.usage.calls + second.usage.calls, in: first.usage.in + second.usage.in, out: first.usage.out + second.usage.out };
  const tries = [{ search: "hybrid", label: first.result.label }, { search: "bm25", label: second.result.label }];
  return { ...chosen, usage, tries, steps: [...chosen.steps, { tool: "second_try", tries, kept: chosen.search }] };
}

async function showSources(index, { q, plan, prevEntities, prevIds, qvec, embed, helper, mode }) {
  let cards, r = null, query = null;
  const previous = plan.about_previous_answer && prevIds.length > 0;
  if (previous) {
    const byId = new Map(index.chunks.map((c) => [c.id, c]));
    cards = prevIds.map((id) => byId.get(id)).filter(Boolean).slice(0, 2 * SHOW_N);
  } else {
    query = subjectOf(String(plan.search_for || "").trim() || q) || q;
    const vec = query === q ? qvec : embed ? await embed(query) : null;
    r = search(index, query, { prevEntities, qvec: vec, mode });
    cards = r.enough ? r.hits.slice(0, SHOW_N).map((h) => h.chunk) : [];
  }
  let sources = [], error = null;
  if (cards.length) {
    try {
      sources = (await helper.sources(cards.map(({ id, kind, title, ref, text }) => ({ id, kind, title, ref, text })))).sources;
    } catch (e) {
      error = e?.code || "helper_failed";
      sources = cards.map(({ id, title, ref }) => ({ id, title, ref, error: "unreadable" }));
    }
  }
  return {
    hits: cards.map((chunk) => ({ chunk })),
    sources,
    ...(error ? { error } : {}),
    result: null,
    steps: previous ? [{ tool: "previous_answer", found: cards.length }] : [{ tool: "search_data", query, found: cards.length, enough: r.enough }],
    entities: r ? r.entities : prevEntities,
    terms: r ? r.terms : [],
    enough: cards.length > 0,
    why: cards.length ? null : previous ? "the previous answer cited no passages" : `Nothing in the data matches this: ${r.why}.`,
    stopped: null,
    search: r ? r.mode : null,
  };
}
