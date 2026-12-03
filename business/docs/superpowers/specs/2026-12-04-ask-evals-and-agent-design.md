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

## Agent (next, option A chosen by the user)

The GameStudio server runs an agent with Gemini, using the repo's existing `GEMINI_API_KEY`, for product teams in the GameStudio Product space. It searches with the same index. It can rephrase and search again, split compound questions, and use a table tool for "which/most/top" questions. The same checker labels every answer. It is judged by the same eval set, extended to score answers, against this baseline. Without a key, the dashboard stays in search-only mode.
