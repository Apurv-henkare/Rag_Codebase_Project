# Ball game dashboard (React)

A one-page React dashboard: what players love and hate about ball games, game by game, where players are, money, trends and design choices.
All of its data comes from one file, `src/data.json`, built from `../data/processed/` and the HPC model outputs in `../data/model_outputs/`.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/, can be opened from any web server
npm run data       # rebuild src/data.json after the data or the models change (runs ../scripts/dashboard_data.py)
npm run page       # one self-contained page for claude.ai: dist-page/ball-games.html (single-bundle build + inline-page.mjs)
```

Charts are hand-built in HTML/SVG (`src/charts.jsx`), so the app needs no chart library. Every chart has a hover/focus tooltip and a Chart/Table switch.
Hovering (or tabbing to) a bar, column, dot or split bar rings that mark and fades the rest back; columns also draw a guide line at the hovered value, and dot lists show it on the axis.
Line charts snap a crosshair, marker and year pill to the nearest point (arrow keys work too); the comparison chart's legend hides or shows a series, and its four series colours stay with their search term.
Bars grow, lines draw and gauges sweep in each time a section opens. All of it is turned off when the system asks for reduced motion.
Colours: praise is blue, complaints are orange, plain amounts are aqua. They were checked for colour-blind separation in light and dark mode.
A sidebar lists the sections and shows one at a time (the address keeps it, e.g. `#games`). Sections already opened keep a ring, and the open one gets the red ball.
Each section has its own bouncing-ball banner (`src/Bouncer.jsx`). It needs no clicks: opening a section from the sidebar drops the ball in, then it loops on its own. The Overview hero is the one place to play with the ball (click or drag to fling it). The red ball is decoration only. The page follows the system light/dark setting, and the hero animation is skipped when reduced motion is on.
Fonts (Unbounded, Atkinson Hyperlegible Next) load from Google Fonts; without a connection the page falls back to system fonts.

## Ask the data (`src/rag/`)

A question box that answers only from this project's data, shows its sources, and labels each answer
**Verified**, **Partially verified** or **No evidence**.

```
npm run rag                     # rebuild src/rag/index.json from ../data (runs ../scripts/rag_index.py)
node src/rag/selftest.mjs       # golden questions, refusals, checker and label tests (add -v for details)
```

- **Index** (`scripts/rag_index.py` → `src/rag/index.json`, about 6.3 MB): one text card per store listing, catalogue game,
  published figure, review theme, game's review themes, group (category, store, year, country), country and per-game
  country ratings, review languages, search-interest term, other ball game, model result and README section, plus up to
  32 review quotes per game (balanced by model sentiment). Every number on a card is written into its text, and the script
  checks that. Blank values are written as "not published". It loads only when the section is opened.
- **Search** (`search.js`): keyword search (BM25 over title and text), names of games, countries, themes and stores
  matched in the question, and a lean towards the kind of card a question needs (money → figures, opinions → themes).
  If no passage covers the question, the answer is No evidence and nothing is written.
- **Writing**: on the published claude.ai link, Claude writes from the 12 passages found (`prompt.js`, the artifact
  `sample` capability, on the viewer's own Claude account). Elsewhere, including `npm run dev`, the answer is the matching
  sentences copied from the passages (`extractive.js`). In the GameStudio Product space, the Gemini agent writes it
  (below).
- **Checking** (`verify.js`): every statement must cite passages that contain its numbers, its names and most of its
  words. Statements that fail are removed and listed under "How this was checked". Verified = all backed and the whole
  question covered; Partially verified = some backed, but something was removed, only partly backed, or not covered;
  No evidence = nothing backed, or the data says the thing is not published.

### Evals (`src/rag/eval/`)

```
npm run eval                    # ranking scores and refusals for 124 questions, compared with the last saved run
npm run eval -- --save          # save this run to src/rag/eval/history.json (do this when a change is kept)
npm run eval -- --check         # exit 1 if a headline score dropped by more than 2 points
npm run eval -- -v              # every question, where its answer card landed, and its label
npm run eval -- --agent         # also run the Gemini agent on every question, side by side with search-only
npm run eval -- --agent --max 20   # the agent on 20 questions spread over the groups (cheaper)
npm run eval:test               # tests for the scores and the question set
```

- **Questions** (`questions.mjs`): 104 answerable questions in 10 groups (game opinions, general opinions, group themes,
  money, game facts, places, trends, method, design, follow-ups) and 20 the data cannot answer. Each answerable question
  lists the cards that answer it (grade 2) or help (grade 1). They are picked by card kind and exact title or id, never
  from what the search returns, and a test checks that every one exists.
- **Tune and holdout**: each group alternates between the two halves. Look at the tune half while changing the search,
  and only check the holdout half at the end, so the thresholds are not fitted to every question.
- **Scores**: Hit@1, Hit@3 and Hit@12 (is an answering card first, in the top 3, in the 12 passages used); MRR (1 / its
  place); nDCG@12 (the whole top 12, graded); Recall@12 (share of the expected cards found); the evidence gate pass rate;
  the share answered, answered from an answering card, and Verified; and the share of out-of-scope questions correctly
  refused.
- Every run lists the misses: answer cards outside the top 12 or below 3rd, answerable questions refused (and whether
  the evidence gate or the answer writer refused them), and out-of-scope questions that were answered.
- Search-only and agent runs are saved and compared separately. `--agent` sends each question's passages to Google and
  costs a few model calls per question; a run with any failed question is not saved.

### Agent (`src/rag/agent/`)

In the GameStudio Product space, a Gemini agent answers in steps. The GameStudio server starts `agent/cli.mjs` with Node
for each question; the browser only sends the question and gets the checked answer back.

- **Steps** (`agent.js`): the question itself is searched first (12 passages, as in search-only mode), and Gemini gets
  those passages with the question. It can then call `search_data` (8 more passages, in other words), `rank_games`
  (`table.js`: ranks store listings by ratings, stars, rating score, installs, estimated revenue, price or release year,
  read from each listing's card) and `answer`. If the first search found too little and Gemini answers without searching
  itself, the answer is sent back once. At most 5 searches or rankings and 6 model calls per question.
- **Checking**: every passage a tool returns gets an id (S1, S2…), and the final answer goes through `verify.js` like any
  other, so the label comes from the data, not from the model. With nothing found, the answer is No evidence.
- **Key**: `GEMINI_API_KEY` in the environment, the `.env` file at the repo root (the one `config.py` reads) or
  `business/.env`; all are git-ignored. Model
  `gemini-3.1-flash-lite` unless `GEMINI_MODEL` says otherwise. Without a key, Ask stays search-only.

```
npm run agent:test              # the agent loop (with a scripted model), the table and the Gemini client
```

### Question types, hybrid search and sources

On the GameStudio server each question now goes through `agent/ask.js`:

1. **Classify** (`../ask/plan.py`, Python): Gemini fills a Pydantic `QuestionPlan` through structured output, and Pydantic
   validates it. `question_type` is **answer**, **show_sources** or **out_of_scope**; `about_previous_answer` says
   whether "where does that come from?" points back at the last answer. With no key or a bad reply, word rules decide.
2. **answer**: the Gemini agent above, with hybrid search, checked by `verify.js` as before. If the answer is not
   Verified, it is written again from BM25's passages, and the one the checker rates higher is kept (a tie keeps the
   hybrid one). The two searches order passages differently and Gemini fails on different questions with each; the
   checker's label needs no answer key, so this works on new questions. It costs a second run on about 30% of
   questions. `--one-try` in the evals turns it off.
3. **show_sources**: hybrid search for what to show (the plan's `search_for`), or the previous answer's cited cards. For
   the top 3 cards, `../ask/sources.py` reads the file each card names (`ref`) and returns the exact rows, as the file
   writes them, plus a check: how many of the card's numbers are in those rows. No AI writes any of it. The page shows
   the file, how the rows were picked, the rows and the check.
4. **out_of_scope**: refused without calling the agent, unless the search says the data does cover the question (then
   the agent decides).

**Hybrid search** (`search.js`, `dense.js`): every card is embedded once with `all-MiniLM-L6-v2` (local, no API;
`npm run embed` writes `vectors/minilm.bin`, 4.5 MB of int8). The question is embedded with the same model. The BM25F
ranking and a dense ranking are merged with Reciprocal Rank Fusion (k = 60, top 50 of each). The dense list is scored
like the BM25F one (similarity mixed with the entity match, then the intent priors), it re-scores BM25's best cards so
both lists rank the same pool, and it counts 0.3 next to BM25's 1. A follow-up whose subject comes from the previous
question ("and who made it?") uses BM25 alone. The browser page and any index without matching vectors use BM25 alone,
as before. Run `npm run embed` again after `npm run rag`.

```
npm run embed                   # embed every card (about 10 minutes on a laptop CPU; the model downloads on first use)
npm run embed -- multilingual   # the same with paraphrase-multilingual-MiniLM-L12-v2 (slower), for comparison
npm run eval -- --hybrid        # the 124-question set with hybrid search, compared with BM25
```

### Golden evals (`src/rag/eval/golden*.mjs`)

`golden.mjs` holds 171 questions written from the data (card titles and texts, and `table.js` rankings), never from
what the system returns: game facts, game and general opinions, paraphrases (no shared words with the card), group
themes, places, trends, money, catalogue, not published, models and method, rankings, comparisons, follow-ups,
show_sources and out of scope. Each has its accepted question types, its gold cards (graded 2 or 1), the facts the
answer must state (copied from the gold cards; a test checks they are there) and, for show_sources, the files the rows
must come from. In every group every 4th question is **test**: 132 dev, 39 test. The test half is run once, at the end.

```
npm run eval:golden -- --search       # retrieval, no API: BM25 vs dense vs RRF variants vs hybrid
npm run eval:golden -- --classify     # the Pydantic classifier: right type, follow-ups that point back
npm run eval:golden -- --agent        # end to end: types, answers, facts, verified, gold cited, source rows, refusals
npm run eval:golden -- --baseline     # plain Gemini with no data, scored on the same facts
#   options: --split dev|test|all  --group <name>  --mode bm25|hybrid|…  --vectors minilm|multilingual  --max N  --one-try  --save  -v
node --test src/rag/eval/golden.test.mjs src/rag/eval/golden_score.test.mjs
```

- **Retrieval**: Hit@1, Hit@3, Hit@5, Hit@12, MRR, nDCG@12 and Recall@12, overall and by group.
- **Classification**: share of questions given an accepted type, and the wanted -> given table.
- **Answers**: answered, fully verified, all required facts stated, cites a gold card; seconds and Gemini calls.
- **show_sources**: rows shown, a gold card shown (and first), the right file, rows read, card numbers found in its rows.
- **Out of scope**: refused.
- Results and what changed between runs: `src/rag/eval/golden_log.md`; saved runs: `golden_history.json`.

First full run (2026-12-04, `gemini-3.1-flash-lite`, all 124 questions), against search-only: answered 76.0% -> 95.2%,
answered from an answering card 65.4% -> 90.4%, Verified 65.4% -> 69.2%, out-of-scope refused 90% -> 100%. About 1.5
model calls, 6,600 tokens in and 1.3 s per question.
