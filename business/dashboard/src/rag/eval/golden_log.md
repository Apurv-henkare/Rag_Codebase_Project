# Golden eval log: hybrid search, the Pydantic classifier and show_sources

Date: 2026-12-05. Index built 2026-11-28 (11,865 cards). Model `gemini-3.1-flash-lite`. Vectors `all-MiniLM-L6-v2`.
Questions: `golden.mjs`, 171 in all, 132 dev and 39 test (every 4th question of each group).
Saved runs: `golden_history.json`. Commands: `npm run eval:golden -- --search | --classify | --agent | --baseline`.

## Rules followed

- The questions, gold cards and required facts were written from the data (card texts, `table.js` rankings) before any
  system output was seen. A test checks every required fact is in its gold card.
- Every change below was chosen on the **dev** split (and, for the fusion weight, also on the older 124-question set).
- The **test** split was run once, at the end, after the code was frozen. Its results are reported as they came,
  including where they disagree with dev. Nothing was changed after seeing them.

## 1. Retrieval (no API)

Hit@k: an answering (grade 2) card is in the top k. MRR: 1 / place of the first one. Recall@12: share of all expected
cards in the 12 passages used.

Dev, 114 questions with gold cards, in the order the search was built:

| Step | Hit@1 | Hit@3 | Hit@5 | Hit@12 | MRR | Recall |
|---|---|---|---|---|---|---|
| BM25 (what the page already had) | 75.4 | 86.8 | 87.7 | 90.4 | 0.809 | 86.9 |
| dense only | 53.5 | 65.8 | 77.2 | 84.2 | 0.623 | 78.2 |
| plain RRF of BM25 + dense (weight 1) | 60.5 | 78.9 | 85.1 | 95.6 | 0.717 | 90.8 |
| RRF, intent priors on the dense list | 69.3 | 85.1 | 92.1 | 96.5 | 0.786 | 93.6 |
| dense list scored like BM25 (entity match + priors), BM25 alone for follow-ups | 75.4 | 88.6 | 93.0 | 95.6 | 0.828 | 93.1 |
| + BM25's best cards re-scored by the dense list | 75.4 | 88.6 | 91.2 | 94.7 | 0.824 | 91.7 |
| **+ dense weight 0.3 (kept)** | **76.3** | 87.7 | 88.6 | 93.0 | **0.825** | 89.5 |

- Plain RRF hurt ranking: dense similarity ignores the game a question names (game-opinion MRR 0.117 dense only), and a
  short follow-up ("and who made it?") has nothing to embed.
- The weight was picked by comparing 0, 0.3, 0.5, 0.7 and 1 on dev **and** on the older 124-question set (which BM25
  was tuned on). Only 0.3 beat BM25 on both for MRR and Hit@1 (old set: MRR 0.801 -> 0.805, Hit@1 70.2 -> 72.1,
  Recall 85.4 -> 86.5, Hit@12 unchanged), at a cost of Hit@3 89.4 -> 86.5 on the old set. Weight 1 gives the best recall
  on dev (91.7) but lowers the old set's MRR to 0.787.
- Biggest gain: paraphrases (no words shared with the card), MRR 0.340 -> about 0.5.

**Test, run once (34 questions with gold cards):**

| | Hit@1 | Hit@3 | Hit@5 | Hit@12 | MRR | nDCG | Recall |
|---|---|---|---|---|---|---|---|
| BM25 | 67.6 | 73.5 | 82.4 | 82.4 | 0.722 | 0.736 | 80.3 |
| **hybrid (kept)** | 64.7 | 73.5 | 85.3 | 91.2 | 0.726 | 0.758 | 87.6 |
| RRF with priors (not kept) | 61.8 | 85.3 | 94.1 | 97.1 | 0.744 | 0.783 | 92.9 |

On test, hybrid finds clearly more of the answering cards than BM25 (Hit@12 +8.8, Recall +7.3), keeps MRR level and
loses one question at Hit@1. The RRF-with-priors variant, which lost to the kept one on dev, did better on test. With
34 questions one question is 3 points, so these differences are a rough signal; the test result was not used to switch.

## 2. The Pydantic classifier (`business/ask/plan.py`)

| | Dev (132) | Test (39) |
|---|---|---|
| Right type (answer / show_sources / out_of_scope) | 100% | 100% |
| Follow-ups that point back at the previous answer | 3 / 3 | - |
| Filled by Gemini (not the fallback rules) | 100% | 100% |

The fallback word rules alone get 131 / 132 on dev (missing "Who won the football World Cup in 2022?"). The rules
were written before the golden set, but by the same author, so they are not an independent check.

## 3. End to end (`agent/ask.js`, hybrid search)

| | Dev | Test (once) |
|---|---|---|
| Answer questions | 108 | 32 |
| answered (not refused) | 89.8% | 81.3% |
| fully verified | 72.2% | 71.9% |
| all required facts stated | 90.6% | 64.3% (14 with facts) |
| cites a gold card | 85.3% | 76.7% |
| show_sources questions | 15 | 4 |
| a gold card shown / from the right file | 93.3% / 93.3% | 100% / 100% |
| gold card shown first | 80.0% | 75.0% |
| card's numbers all found in its rows | 70.0% | 50.0% |
| out-of-scope refused | 100% (9) | 100% (3) |
| Gemini calls per question | 1.07 | 1.18 |
| seconds per question | 1.7 | 1.9 |

- show_sources on dev was first 73.3% shown: the plan's `search_for` kept words such as "source" and "entry", which no
  card contains, so the evidence gate stopped it, and "source" pulled the method notes up. The fix (dev only): leave
  request words out of that search (`ask.js` `subjectOf`). Still missed: "ball game rankings for Japan" ("rankings" is
  not a word the country cards use).
- "Numbers found in its rows" below 100% is mostly cards that state worked-out numbers (a country's total ratings is a
  sum over rows; yearly search averages), not wrong rows.
- Answer misses are mostly refusals ("I couldn't find that") on paraphrased opinion questions whose card was found, and
  a few facts not stated (a ranking's top game, the data counts). "Not published" questions are counted as not
  answered when the reply is the correct "not published" refusal (np01, np04: the fact is stated).

## 4. Baseline: plain Gemini, no data, same fact scorer

| | Dev (53 with facts) | Test (14 with facts) |
|---|---|---|
| plain Gemini, all facts stated | 28.3% | 28.6% |
| this RAG, all facts stated | 90.6% | 64.3% |

Plain Gemini knows the classic catalogue (dev 100%) but not this data's store numbers, trends or model results.

## 5. End to end: hybrid vs BM25 alone (dev, same 132 questions, same everything else)

| Answer questions (108) | BM25 | hybrid |
|---|---|---|
| answered | 91.7% | 89.8% |
| fully verified | 69.4% | 72.2% |
| all required facts stated | 88.7% | 90.6% |
| cites a gold card | 87.3% | 85.3% |

| Fully verified, by group | BM25 | hybrid |
|---|---|---|
| game opinions (11) | 18.2% | 45.5% |
| paraphrases (12) | 16.7% | 50.0% |
| general opinions (9) | 77.8% | 33.3% |
| group themes (9) | 77.8% | 55.6% |
| models and method (8) | 62.5% | 87.5% |

Overall the two are about level: every difference is 2 or 3 questions of 108, and the agent's own extra searches make
up for much of what BM25's first search misses. Hybrid helps where the question's words differ from the card's
(paraphrases, game opinions) and does worse on general opinion and group questions. Same model calls (about 1.05
per question) and time. The BM25 run used the show_sources fix; the hybrid run above was before it.

## 6. Fixing the weak groups: evidence gate, prompt, and a second try with BM25 (dev)

Section 5 showed hybrid behind BM25 on general opinions (3 vs 7 of 9) and group themes (5 vs 7 of 9), with the same
result on every rerun. Retrieval was not the cause: hybrid found the gold card as well as BM25 on both groups (general
opinions MRR 0.917 vs 0.926). Two causes, found by reading the answers:
- the evidence gate counted verbs such as "find" ("Do players find ball games relaxing?") as words a card must have;
  no card has them, so the first search said "not enough" and, with hybrid's passage order, Gemini gave up;
- with more single-game cards in places 5-12, Gemini added loose summaries ("individual games vary") that the checker
  could only partly back, so the answer became Partial.

Changes, in order, each measured on dev:
- **A1 gate** (`search.js` `ASK_VERBS`): find, feel, think, talk, mention, consider no longer count in the evidence gate
  (they still count for ranking). Old 124-question set, search only: gate pass 88.5% -> 90.4%, answered 76.0% -> 77.9%,
  out-of-scope refused unchanged at 90%.
- **A2 prompt** (`agent.js` rule 2): each statement says what its cited passages say, in their words; no summary
  statements about passages it does not cite.
- **B second try** (`ask.js` `betterOfTwo`): an answer from hybrid search that is not Verified is written again from
  BM25's passages, and the one the checker rates higher is kept (a tie keeps hybrid). The label needs no answer key.
  Upper bound from the section 5 runs, before building it: Verified 78 -> 87 of 111.

| Answer questions (108), dev | hybrid before | BM25 after A | hybrid after A | **hybrid after A + B** |
|---|---|---|---|---|
| answered | 89.8% | 94.4% | 91.7% | **95.4%** |
| fully verified | 72.2% | 75.0% | 74.1% | **83.3%** |
| all required facts stated | 90.6% | 86.8% | 88.7% | **90.6%** |
| cites a gold card | 85.3% | 87.3% | 86.3% | **89.2%** |
| Gemini calls per question | 1.07 | 1.02 | 1.04 | 1.35 |

| Fully verified, by group | hybrid before | BM25 after A | hybrid after A | hybrid after A + B |
|---|---|---|---|---|
| general opinions (9) | 33.3% | 66.7% | 88.9% | 88.9% |
| group themes (9) | 55.6% | 66.7% | 77.8% | 77.8% |
| game opinions (11) | 45.5% | 36.4% | 54.5% | 63.6% |
| paraphrases (12) | 50.0% | 66.7% | 50.0% | 83.3% |

- The second try ran on 30 of 132 questions and switched to the BM25 answer on 10 (5 of them paraphrases).
- Verified is the checker's own label, which B chooses by, so it would rise anyway. The scores the checker does not set
  rose too (facts stated +1.9, gold card cited +2.9 points), so the switched answers are better, not just labelled so.
- Cost: about 30% more Gemini calls. The measured time per question in this run was 3.7 s (vs 1.5 s), more than the
  extra calls explain; Gemini's response time varied during the run.

Old 124-question set, end to end with hybrid + second try (`npm run eval -- --hybrid --agent`), against the first agent
run (2026-12-04, BM25, one try): answered 95.2% -> 96.2%, answered from an answer card 90.4% -> 92.3%, Verified 69.2% ->
79.8%, out-of-scope refused 100% -> 100%; 1.5 -> 2.1 model calls per question.

The test split was not run again. It was used once (section 1-4) before these changes, so a new test run would no
longer be a clean held-out result; these changes are judged on dev and the old set only.

## Not done

- Multilingual vectors (`npm run embed -- multilingual`): the run was stopped by the machine's low memory and was not
  repeated, so there is no comparison with `paraphrase-multilingual-MiniLM-L12-v2`.
