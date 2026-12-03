# Ask the data: stronger evals, then an agent

Status: evals built 2026-12-04 (user: "go with option A, build the evals first"). The agent is next.

## Why

The old self-test only checked whether a known card appeared somewhere in the top 12, on 27 in-house questions whose thresholds were tuned on the same questions. It could not say how good the ranking is, how often real questions are refused, or whether a change made things better or worse.

## Evals (built)

- 124 questions in `dashboard/src/rag/eval/questions.mjs`:
  - 104 answerable, in 10 groups;
  - 20 out of scope.
- Expected cards are graded: 2 answers the question, 1 is useful. They are chosen by kind and exact title or id from the data, never from search results. A test fails if any of them does not exist.
- The questions alternate between a tune half and a holdout half within each group.
- Scores:
  - Hit@1, Hit@3, Hit@12, MRR, nDCG@12 and Recall@12;
  - evidence gate pass rate;
  - answered and Verified rates (search-only mode);
  - out-of-scope refusal rate;
  - search time.
- `npm run eval -- --save` keeps a history in `eval/history.json`. `--check` fails on a drop of more than 2 points in Hit@3, MRR, nDCG, Recall, answered or refused.

### Baseline (2026-12-04, index of 2026-11-28)

| | all | tune | holdout |
|---|---|---|---|
| Hit@1 | 70.2% | 67.3% | 73.1% |
| Hit@3 | 89.4% | 90.4% | 88.5% |
| MRR | 80.1% | 78.8% | 81.4% |
| nDCG@12 | 80.9% | 80.0% | 81.9% |
| Recall@12 | 85.4% | 86.9% | 83.8% |
| Passed evidence gate | 88.5% | 84.6% | 92.3% |
| Answered (search-only) | 76.0% | 71.2% | 80.8% |
| Out of scope refused | 90.0% | 90.0% | 90.0% |

What it shows:
- **Ranking is good. Answering is the weak spot.** 25 answerable questions get "No evidence":
  - 12 stop at the evidence gate, because the question's words differ from the cards' words ("money grab", "relaxing", "checkpoints");
  - 13 pass the gate, but the search-only writer finds no sentence to copy, even though the answer card is in the top 12 ("Who made Red Ball 4?").
- **Weakest groups:** design (models of features vs ratings), group themes and method.
- **Wrongly answered:** two out-of-scope questions ("next year's earnings", "PlayStation 5 price").

## Agent (built 2026-12-04, option A chosen by the user)

The user chose option A: Gemini, run by the GameStudio server, for product teams in the Product space, using the repo's `GEMINI_API_KEY`. Each question's passages are sent to Google. Without a key, Ask stays search-only.

### How it is built

- **Where it runs.** The GameStudio server (Python) starts `business/dashboard/src/rag/agent/cli.mjs` with Node, once per question (my call).
  - Why: the agent reuses the page's own search, index and checker, so nothing is ported to Python and the two cannot drift apart.
  - Cost: about 1 s per question to load the index, small next to Gemini's latency.
  - The rejected option was to run the loop in the browser behind a Gemini proxy. That would have put a general Gemini relay on the server.
- **What the browser sends.** Only the question, the last two turns and the names carried over for follow-ups.
  - The server returns the checked answer, the card ids in source order, and the steps taken.
  - The page shows its own copies of the cards.
- **Tools.**
  - `search_data`: the existing search, returning up to 8 passages.
  - `rank_games`: a table of the 1,702 store listings, read from their cards' templated text, for "which/most/top N" questions. Its rows are cards, so the checker verifies them like any passage.
  - `answer`: the same {answerable, claims, gaps, followups} format the checker already takes.
- **The first search.** It runs before Gemini's first step, on the question itself (12 passages, like search-only). Gemini gets those passages with the question, so the agent never starts with less than search-only mode.
- **The push-back.** If that first search found too little and Gemini answers without searching itself, the answer is sent back once with "search again first".
- **The data's own words.** The instructions list them, such as "Average rating and popularity by <feature>" and "Ball games in <country> (App Store)".
- **Why both of the last three.** They were added after the first real run. There, Gemini searched once in its own words and gave up when those missed ("most popular in India", "do ads lower ratings").
- **Limits.** At most 5 tool calls and 6 model calls per question. The last call may only answer.
- **Labels.** The labels still come from `verify.js`. An answer with nothing found behind it is No evidence, whatever the model says.
- **Follow-ups.** They carry over the question's names plus the games the answer cited. So "it", after "which game has the most ratings?", is that game.
- **Model.** `gemini-3.1-flash-lite`, the same as `config.py`, unless `GEMINI_MODEL` is set. Requests are called with temperature 0 and forced tool calls. The model's own turns are sent back unchanged, because Gemini needs its thought signatures.
- **Server protections.**
  - `/workspace/ask` is for product sessions only, same origin, JSON only, 16 KB at most.
  - Each session can ask 30 questions per 10 minutes.
  - Two questions run at a time, with 90 s each.
  - Errors come back as codes, and the page explains them and falls back to search-only.
  - The key is read only by the Node program and never reaches the browser.

### Results

Tests:
- agent loop, table, Gemini client and command: 33 Node tests, with a scripted model over the real index and checker;
- Ask route and runner: 14 Python tests;
- the existing suites still pass.

Browser walkthrough in the Product space, with a scripted model in place of Gemini:
- answers labelled and cited;
- the table answers "most ratings";
- a follow-up answers about the right game;
- out of scope gets No evidence.

Real runs on `gemini-3.1-flash-lite`, all 124 questions, against search-only on the same questions:

| | search-only | first agent (20 questions) | agent (all 124) |
|---|---|---|---|
| Answered (in scope) | 76.0% | 70.6% (search-only 70.6% on those 20) | 95.2% (tune 92.3%, holdout 98.1%) |
| Answered from an answering card | 65.4% | 64.7% | 90.4% |
| Verified | 65.4% | 58.8% | 69.2% |
| Out of scope refused | 90.0% | 100% (3 questions) | 100% |
| Model calls / tokens in per question | – | 2.0 / 4,400 | 1.5 / 6,600 |

What the numbers say:
- The ranking scores match search-only, because the agent starts from the same first search.
- **What the agent adds is answering.** It writes answers where the extractive writer found nothing to copy, and it searches again in the data's own words.
- **Most agent answers are Partially verified rather than Verified.** The checker finds part of their wording outside the cited passages. That is the next thing to look at.
- **Five answerable questions still get No evidence.** They include "Who developed Helix Jump?" and "Which ball games lead in Germany?"
