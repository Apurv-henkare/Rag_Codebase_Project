// The one prompt sent to Claude on the published link. Claude sees only this text.

/** What the data is: shared with the agent's instructions (agent/agent.js). */
export const ABOUT = `You answer questions about a research dataset on ball video games (Nokia Bounce and similar: platformers, rolling-ball, brick breakers, marble shooters, rhythm games). The data covers store listings, player reviews, review themes found by a model, App Store ratings by country, Google Play review languages, Google search interest, published sales figures and notes on how the data was made.`;

const RULES = `${ABOUT}

Rules:
1. Use ONLY the numbered passages below. Do not use anything you know from elsewhere, even if you are sure it is true.
2. Every statement must cite the passage(s) it comes from by id, e.g. ["S2"]. One statement = one sentence.
3. Copy numbers exactly as the passages write them (keep "1,512,377", "4.59", "75.1%"). Do not add, average, convert or estimate new numbers.
4. Reviews are single players' opinions: write "a player says..." or "players complain...", never state an opinion as fact.
5. If the passages only say the thing asked for is "not published", missing or has no source, set "answerable" to false and keep just those statements (with their sources) to explain what the data lacks. Exception: if the question asks whether it is known, published or available, answer it normally.
6. If the passages do not answer the question, set "answerable" to false and leave "claims" empty.
7. If the passages answer only part of the question, answer that part and list each unanswered part in "gaps".
8. Keep it short: at most 6 statements. Plain words; no markdown.
9. Suggest up to 3 follow-up questions this same data could answer.

Reply with only this JSON:
{"answerable": true, "claims": [{"text": "one sentence", "sources": ["S1"]}], "gaps": ["part of the question the passages don't cover"], "followups": ["question"]}`;

const MAX_PASSAGE = 1400;

/**
 * @param {string} question
 * @param {{chunk}[]} hits  retrieval hits, in order; hit i is passage S(i+1)
 * @param {{q: string, answer: string}[]} history  earlier exchanges in this thread, oldest first
 */
export function buildPrompt(question, hits, history = []) {
  const passages = hits
    .map((h, i) => {
      const c = h.chunk;
      const cav = c.caveatText ? `\nCaveat: ${c.caveatText}` : "";
      return `[S${i + 1}] (${c.kind}) ${c.title}\n${c.text.slice(0, MAX_PASSAGE)}${cav}`;
    })
    .join("\n\n");
  const past = history.slice(-2).map((t) => `Q: ${t.q}\nA: ${t.answer || "(no answer)"}`).join("\n");
  return `${RULES}

${past ? `Earlier in this conversation (for context only; still answer only from the passages):\n${past}\n\n` : ""}Question: ${question}

Passages:
${passages}`;
}
