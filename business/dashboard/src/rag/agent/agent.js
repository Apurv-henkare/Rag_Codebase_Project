// The Ask-the-data agent. Gemini works in steps with three tools: search_data (the page's own search),
// rank_games (a table of the store listings) and answer. Every passage a tool returns gets a stable id (S1, S2…),
// and the final answer goes through the same checker as every other answer, so its label comes from the data,
// never from the model. Runs in Node on the GameStudio server (agent/cli.mjs); the model call is passed in.
import { search } from "../search.js";
import { verifyAnswer } from "../verify.js";
import { ABOUT } from "../prompt.js";
import { rankGames, BY, STORES } from "./table.js";

export const MAX_TOOL_CALLS = 5;
const FIRST_SEARCH = 12; // the question itself, as many passages as search-only mode uses
const PER_SEARCH = 8;
const MAX_PASSAGE = 1000;
const CATEGORIES = ["Rolling ball", "Physics and bouncing", "Ball platformers", "Marble shooters", "Rhythm and hybrid", "Boulder action", "Not classified"];

export const SYSTEM = `${ABOUT}

What the data has, in the words its passages use:
- Store listings, titled "<Game> (Google Play)", "(App Store)" or "(Steam)": developer, release year, price or "free to download", installs, ratings, average stars, rating score.
- Player reviews and review themes: "What players say about <game>"; themes such as "Theme: Too many ads", "crashes freezes", "wants more levels"; "Review themes: category <name>", or by store, year or country.
- Places: "Ball games in <country> (App Store)" lists a country's top games by ratings; "Where <game> is rated (App Store countries)"; "Review languages for <game>".
- "Search interest: <game>": Google search interest over time.
- Published figures ("<Game>: units sold", downloads, revenue) and the "original catalogue" of classic ball games (developer, platforms, year).
- Model results: "Review sentiment model", "Game-success model", "What goes with rating percentile in store", and "Average rating and popularity by <feature>", where the feature is one of: has ads, has iap, works offline, has multiplayer, has checkpoints, has level editor, has leaderboards, has skins, has boss fights, is free, control type, ball game category, platform.
- How the data was made: "Ball game data" and "Models" notes on collection, columns, money, player demographics and limits.

You work in steps, with tools:
- Your first message has a first search for the question itself, with passage ids S1, S2…
- search_data finds up to ${PER_SEARCH} more passages. If the first search says enough is false, or its passages miss part of the question, search again with the data's own words from the list above, for what this question asks (for example "money grab" -> "greedy pay to win"). Search each part of a question that has several parts separately. Search at least once more before deciding the data cannot answer.
- rank_games ranks the store listings by a number (ratings, stars, rating score, installs, estimated revenue, price, release year). Use it for "which game has the most…", "top 5…" and "highest rated…" questions.
- answer gives your final answer. Call it once, at the end. Use at most ${MAX_TOOL_CALLS} searches and rankings before it.

Rules for the answer:
1. Use ONLY passages your tools returned. Do not use anything you know from elsewhere, even if you are sure it is true.
2. Every statement cites the id(s) of the passages it comes from in "sources", e.g. ["S2"]. One statement = one sentence.
   Each statement says what its cited passages say, in their words (theme names, game names, numbers). Do not write
   summary statements about passages you do not cite, such as "individual games vary" or "many games mention this".
3. Copy numbers exactly as the passages write them (keep "1,512,377", "4.59", "75.1%"). Do not add, average, convert or estimate new numbers.
4. Reviews are single players' opinions: write "a player says..." or "players complain...", never state an opinion as fact.
5. If the passages only say the thing asked for is "not published", missing or has no source, set answerable to false and keep just those statements (with their sources) to explain what the data lacks. Exception: if the question asks whether it is known, published or available, answer it normally.
6. If the passages do not answer the question, set answerable to false and leave claims empty. Questions about games, companies or numbers this data does not cover, or about the future, are not answerable, even when a search returns something nearby.
7. If the passages answer only part of the question, answer that part and list each unanswered part in gaps.
8. Keep it short: at most 6 statements. Plain words; no markdown.
9. Suggest up to 3 follow-up questions this same data could answer.`;

const S = (type, description, extra = {}) => ({ type, description, ...extra });
export const TOOL_DECLARATIONS = [
  {
    name: "search_data",
    description: `Search the dataset. Returns up to ${PER_SEARCH} passages (id, kind, title, text) and whether they cover the query (enough).`,
    parameters: S("OBJECT", "", { properties: { query: S("STRING", "What to look for, in the data's own words") }, required: ["query"] }),
  },
  {
    name: "rank_games",
    description: "Rank store listings (Google Play, App Store, Steam) by a number their store page gives. Each row has a passage id to cite.",
    parameters: S("OBJECT", "", {
      properties: {
        by: S("STRING", "The number to rank by", { enum: BY }),
        order: S("STRING", "desc = most first (default), asc = fewest first", { enum: ["desc", "asc"] }),
        store: S("STRING", "Only this store", { enum: STORES }),
        category: S("STRING", "Only this kind of ball game", { enum: CATEGORIES }),
        released_from: S("INTEGER", "Only games released in or after this year"),
        released_to: S("INTEGER", "Only games released in or before this year"),
        free: S("BOOLEAN", "true = only free games, false = only paid games"),
        min_ratings: S("INTEGER", "Only games with at least this many ratings"),
        limit: S("INTEGER", "How many rows (1 to 15, default 10)"),
      },
      required: ["by"],
    }),
  },
  {
    name: "answer",
    description: "Give the final answer. Call this once, last.",
    parameters: S("OBJECT", "", {
      properties: {
        answerable: S("BOOLEAN", "false if the passages do not answer the question"),
        claims: S("ARRAY", "One sentence each, with the passage ids it comes from", {
          items: S("OBJECT", "", { properties: { text: S("STRING", "One sentence"), sources: S("ARRAY", "Passage ids, e.g. S2", { items: S("STRING", "") }) }, required: ["text", "sources"] }),
        }),
        gaps: S("ARRAY", "Parts of the question the passages do not cover", { items: S("STRING", "") }),
        followups: S("ARRAY", "Up to 3 follow-up questions the data could answer", { items: S("STRING", "") }),
      },
      required: ["answerable", "claims"],
    }),
  },
];

/**
 * @param {object} index  buildIndex() output
 * @param {string} question
 * @param {{callModel: Function, history?: {q, answer}[], prevEntities?: string[], maxSteps?: number, signal?: AbortSignal,
 *          embed?: (text: string) => Promise<Float32Array>, mode?: string}} opts
 *   embed: the question embedder (dense.js), for hybrid search; without it every search is BM25
 * @returns {Promise<{result, hits: {chunk}[], steps: object[], entities: string[], terms: string[], enough: boolean,
 *                    usage: {calls, in, out}, stopped: null|"step_limit"|"no_tool_call"}>}
 */
export async function runAgent(index, question, { callModel, history = [], prevEntities = [], maxSteps = 6, signal, embed = null, mode } = {}) {
  const hits = [];
  const ids = new Map(); // card id -> "S3"
  const steps = [];
  let found = false;
  const cite = (chunk) => {
    if (!ids.has(chunk.id)) { hits.push({ chunk }); ids.set(chunk.id, `S${hits.length}`); }
    return ids.get(chunk.id);
  };

  const vectorFor = async (q) => (embed ? (await embed(q)) : null);
  const searchFor = async (query, n) => {
    const q = String(query || "").trim();
    if (!q) return { error: "query is empty" };
    const r = search(index, q, { prevEntities, qvec: await vectorFor(q), mode });
    if (r.enough) found = true;
    const passages = r.hits.slice(0, n).map((h) => {
      const c = h.chunk;
      return { id: cite(c), kind: c.kind, title: c.title, text: c.text.slice(0, MAX_PASSAGE), ...(c.caveatText ? { caveat: c.caveatText } : {}) };
    });
    steps.push({ tool: "search_data", query: q, found: passages.length, enough: r.enough });
    return { enough: r.enough, ...(r.enough ? {} : { why: r.why }), passages };
  };
  const tools = {
    search_data: ({ query }) => searchFor(query, PER_SEARCH),
    rank_games(args) {
      const r = rankGames(index, args);
      if (r.error) return { error: r.error };
      if (r.rows.length) found = true;
      steps.push({ tool: "rank_games", args, found: r.rows.length });
      return {
        total: r.total, ...(r.note ? { note: r.note } : {}),
        rows: r.rows.map(({ chunk, shown }) => ({ id: cite(chunk), game: chunk.title, value: shown })),
      };
    },
  };

  // the agent never starts with less than search-only mode has: the question's own search comes first
  const first = await searchFor(question, FIRST_SEARCH);
  const past = history.slice(-2).map((t) => `Q: ${t.q}\nA: ${t.answer || "(no answer)"}`).join("\n");
  const contents = [{
    role: "user",
    parts: [{ text: `${past ? `Earlier in this conversation (for context only; still answer only from passages your tools return):\n${past}\n\n` : ""}Question: ${question}\n\nFirst search, for the question itself:\n${JSON.stringify(first)}` }],
  }];
  const usage = { calls: 0, in: 0, out: 0 };
  let final = null, stopped = null, toolCalls = 0, pushedBack = false;

  for (let step = 0; step < maxSteps; step++) {
    const last = step === maxSteps - 1;
    const res = await callModel({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents,
      tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      toolConfig: { functionCallingConfig: last ? { mode: "ANY", allowedFunctionNames: ["answer"] } : { mode: "ANY" } },
      generationConfig: { temperature: 0 },
    }, { signal });
    usage.calls++; usage.in += res.usage?.in || 0; usage.out += res.usage?.out || 0;
    contents.push(res.content.role ? res.content : { ...res.content, role: "model" }); // unchanged: keeps thought signatures
    const calls = (res.content.parts || []).filter((p) => p.functionCall).map((p) => p.functionCall);
    if (!calls.length) { stopped = "no_tool_call"; break; }
    const done = calls.find((c) => c.name === "answer");
    // a first search that found too little, and no search of its own: send the answer back once
    if (done && !first.enough && toolCalls === 0 && !pushedBack && !last) {
      pushedBack = true;
      contents.push({ role: "user", parts: [{ functionResponse: { name: "answer", ...(done.id ? { id: done.id } : {}), response: {
        error: "The first search found too little. Search again first, with the data's own words from the list in your instructions, then answer.",
      } } }] });
      continue;
    }
    if (done) { final = done.args || {}; break; }
    const parts = []; // one tool at a time, so passage ids (S1, S2…) are given in the order the calls were made
    for (const c of calls) {
      let response;
      if (!tools[c.name]) response = { error: `unknown tool ${c.name}` };
      else if (++toolCalls > MAX_TOOL_CALLS) response = { error: "Search limit reached: call answer now with what you have." };
      else response = await tools[c.name](c.args || {});
      parts.push({ functionResponse: { name: c.name, response, ...(c.id ? { id: c.id } : {}) } });
    }
    contents.push({ role: "user", parts });
    if (last) stopped = "step_limit";
  }

  const base = search(index, question, { prevEntities, qvec: await vectorFor(question), mode });
  const result = verifyAnswer(final, hits, { enough: found, why: "no search found passages that cover the question" }, index);
  // what a follow-up's "it" can refer to: the question's own names plus the games the answer cited
  // (after "which game has the most ratings?", "it" is the game in the answer)
  const cited = result.claims.flatMap((c) => c.sources).map((s) => hits[Number(s.slice(1)) - 1]?.chunk).filter(Boolean);
  const games = [...new Set(cited.flatMap((c) => c.entities || []).filter((e) => e.startsWith("game:")))].slice(0, 3);
  const entities = [...new Set([...base.entities, ...games])];
  return { result, hits, steps, entities, terms: base.terms, enough: found, usage, stopped, search: base.mode };
}
