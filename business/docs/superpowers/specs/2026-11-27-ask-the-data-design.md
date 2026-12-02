# "Ask the data": a grounded question-answering section for the ball-game dashboard

Status: draft for review, 2026-11-27. Branch `rag-assistant` (made from `business`). Nothing is staged or committed.

## Why

The dashboard answers questions through charts, so a specific question means clicking through sections and tables. Examples: "What do players complain about in Stack Ball?", "Which countries rate Geometry Dash highest?", "Is Zuma's revenue known?". The new section lets anyone with the dashboard link type the question and get an answer built only from this project's data. The answer cites its sources and carries a trust label, so a reader can tell what is backed by the data and what is not.

## Goals

- A new sidebar section, **Ask the data**, that works like a chat assistant: a question box, a thread of answers, follow-up questions.
- Every statement in an answer cites the passages it came from. Sources are shown beside the answer.
- Each answer carries one label, set by **checks in the page's code, not by the model's own say-so**:
  - **Verified**: every statement is backed by the cited sources and the question is fully covered.
  - **Partially verified**: some statements are backed, but part of the question has no data, or some statements were only partly backed.
  - **No evidence**: the data does not answer the question. No answer is written. The page says what it searched and what it does cover.
- The assistant does not answer from general knowledge. If the data doesn't have it, it says so.
- Works on the published claude.ai link (Claude writes the answer) and locally with `npm run dev` (search-only answer, see below).

## Non-goals

- No server, no API key, no new HPC training.
- Not a general chatbot: no web, no outside knowledge, no opinions beyond what reviews say.
- It does not replace the charts or the existing name search (`SmartSearch.jsx`).

## Anti-goals (a failure even if it runs)

- A number in an answer that is not in the data.
- The label says **Verified** when a statement isn't backed.
- The dashboard gets slower to open. The question index must not delay the other sections.

## Constraints

- The dashboard is a static Vite + React app with hand-built SVG charts and no chart library. It is published as one self-contained HTML file (page limit 16 MB).
- On the published link the page has **no network**. Everything the assistant searches must be built into the page.
- Claude is reached through the artifact `sample` capability. It runs on the viewer's own Claude account, the viewer is asked for consent on the first call, input is capped at 256 KiB, and calls are made only when the viewer clicks Ask. Locally `window.claude` does not exist, so the page falls back to search-only.
- Most of the source data is not in git (`data/raw/`, `reviews.csv`, `review_sentiment.csv.gz`). The index is built from the local files, and the built index file is what ships with the dashboard.

## Approaches

| | How | Trade-off |
|---|---|---|
| A. Python service + Gemini (like the Inflate RAG at the repo root) | FastAPI on this PC with FAISS + BM25, Gemini writes | Answers read naturally, but the section is dead on the published link |
| B. Browser only, no AI writing | Search in the page; the answer is assembled from matching facts and quotes | Works everywhere and can't invent anything, but reads like a report, not an assistant |
| **C. Browser search + Claude on the published link (picked)** | Search in the page; on the published link Claude writes from the retrieved passages and the page checks every statement; locally it falls back to B | Natural answers on the shared link, still checked by code; local runs are search-only |

The user picked **C**: other people will use the shared link.

## What data goes in (the corpus)

Each chunk is one self-contained "card" of text plus the raw numbers behind it, so an answer can be checked against those numbers.

| Source file | One chunk per | About | Why |
|---|---|---|---|
| `processed/games.csv` | store listing | 1,702 | Title, store, developer, year, category, price, free/ads/IAP, installs range, ratings, stars, revenue estimate, design features, description excerpt |
| `processed/catalogue_50_enriched.csv` | catalogue game | 50 | History, platforms, business model, and published or missing revenue and sales for the original 50 |
| `processed/published_figures.csv` | published figure | 18 | Real sales and revenue figures, each with its source URL and confidence |
| `model_outputs/dashboard/themes.csv` | theme | 44 | What players praise and complain about overall, with example quotes |
| `theme_by_game.csv` + `game_sentiment.csv` | game | ~190 | Each game's most-praised and most-criticised themes with counts and lift, plus star vs text positive share |
| `theme_by_category / _platform / _year / _country.csv` | group | ~45 | Themes by category, store, year and country |
| `processed/country_ratings.csv` | game, and country | ~520 + 30 | Where each iOS game's ratings come from, and each country's top games |
| `processed/play_language_activity.csv` | game | 51 | Android review languages per game |
| `processed/search_interest.csv` | search term | 33 | Peak month, peak level, recent level and first year of interest |
| `processed/other_titles.csv` | title | 1,674 | Nokia-era, historical and itch.io ball games (titles, years, prices only) |
| `success_importance / _feature_levels.csv`, `stars_vs_text.csv`, `*_metrics.json` | feature or table | ~40 | Model results, with the "weak model, associations not causes" caveat attached |
| `data/README.md`, `hpc/README.md` | heading section, 150–250 words | ~40 | Method, sampling and caveat questions ("is this revenue real?") |
| `processed/reviews.csv` + `review_sentiment.csv.gz` | review (split at sentence ends if over 600 characters) | ~12–15k | Player quotes: per game up to 60 distinct reviews of 80+ characters, balanced by model sentiment, helpful and recent first |

**Left out:** `data/raw/` (the processed files already hold it), the Steam intermediate files, the full 790k reviews (too big, and most are a few words like "Good"), `clusters.csv` (internal working file), and the model weights.

Target: about 20k chunks and an index of **6 MB or less**, loaded only when the Ask section is first opened.

## Parsing and chunking

- A new script, `scripts/rag_index.py` (pandas, run with `.venv`), writes `dashboard/src/rag/index.json`. It runs with `npm run rag`.
- Each chunk has: `id`, `kind` (game, catalogue, figure, theme, game_themes, group_themes, country, language, trend, title, model, doc, review), `title`, `text` (plain sentences), `facts` (field → raw value), `ref` (file plus row key or heading, shown to the reader), `entities` (normalised game titles and ids, developer, country, theme, category, platform) and `caveat` (for example "revenue is owners × price, a rough estimate").
- Numbers are written in `text` exactly as they are in `facts`, so the checker can match them.
- **Blank means "not published"**, the project's rule. Fields people ask about (revenue, sales, iOS installs) are written out as "not published", so "we don't know" is itself a grounded answer.
- Review text is kept verbatim. Reviews store no reviewer names, so none can leak.

## Retrieval (in the browser, `src/rag/search.js`)

1. **Tokenise:** lowercase, strip accents, a light English stemmer, stop words removed, numbers and years kept.
2. **Entity linking:** find game titles and aliases, developers, countries (names and codes), themes, categories, stores and search terms in the question. A follow-up question inherits the entities of the previous one ("and on iOS?").
3. **BM25F** over title (weighted higher) and text. The inverted index is built when the section first opens, not on page load.
4. **Boosts:** chunks about a linked entity get a boost. The question's intent sets a prior on chunk kind: money words lean to figure, catalogue and game cards plus the money docs; complain/love to themes and reviews; where/country to country and language cards; trend and over-time to trend and year cards; method and accuracy to docs and model cards.
5. **Synonyms:** a small hand-made map (ads ↔ adverts, cost ↔ price, earn ↔ revenue/sales).
6. **Diversity:** top 12 passages, at most 4 reviews and at most 3 of the same kind and entity.
7. **Evidence threshold:** if the best score is below a tuned cut-off and no entity matched, the answer is **No evidence** and Claude is not called.

## Writing the answer (published link)

- One `sample.json` call on the default tier when the viewer clicks Ask, with a Stop button, a "Thinking…" state and per-error-code messages. If the viewer declines (`not_granted`) or sampling is unavailable, the page switches to search-only for that view.
- The prompt holds the rules, the question, the last two exchanges (condensed) and the numbered passages (`S1`…`S12`: kind, title, text, caveat). The rules:
  - Use only the passages, and cite every statement.
  - Copy numbers exactly as written.
  - Reviews are individual players' opinions: say "players say", not "the game is".
  - If the passages don't answer the question, set `answerable: false`.
  - List the parts of the question the passages don't cover in `gaps`.
- Reply shape: `{"answerable": bool, "claims": [{"text": "...", "sources": ["S3", "S7"]}], "gaps": ["..."], "followups": ["..."]}`.

## Checking (`src/rag/verify.js`, used in both modes)

Each statement is checked against the passages it cites:

1. It cites at least one passage that exists.
2. **Numbers:** every number in the statement (integers, decimals, percentages, years, money; 1.2M = 1,200,000 = 1.2 million; share 0.34 = 34%; rounding to the precision written) appears in a cited passage's text or facts.
3. **Names:** game titles, countries, developers and themes named in the statement appear in a cited passage.
4. **Wording:** at least half of the statement's content words (after stemming) appear in the cited passages. The threshold is tuned on the test questions.

| Statement result | Rule |
|---|---|
| backed | passes all four |
| partly backed | passes 1–3, fails 4 |
| not backed | fails 1, 2 or 3 |

Statements that are not backed are **taken out of the answer** and listed under a collapsed "Removed: not backed by the data". Partly backed ones stay, underlined and marked.

| Answer label | Rule |
|---|---|
| Verified | answerable, at least one statement, all backed, no gaps |
| Partially verified | at least one backed statement, and some partly backed or removed statements, or gaps |
| No evidence | below the retrieval threshold, `answerable: false`, or no backed statement |

## Search-only answer (local, or Claude unavailable)

Built from the same retrieved passages. For each top card the page picks the sentences that contain the question's words, and adds review quotes when the question is about opinions. Every sentence is copied from a source, so each one is backed by construction. The label then comes from coverage:

- **Verified:** every linked entity and key question word is covered.
- **Partially verified:** only some are covered.
- **No evidence:** the threshold was not met.

A banner says: "Search-only: Claude isn't available here, so this shows the matching facts directly."

## The screen

```
┌ sidebar ─────────┐ ┌ Ask the data ─────────────────────────────────────────────┐
│ Overview         │ │ (bouncing-ball banner, like the other sections)            │
│ Loved and hated  │ │ Ask about games, players, money, trends or how this data   │
│ …                │ │ was made. Answers come only from this project's data.      │
│ Design choices   │ │ [What do players hate about Stack Ball?] [Is Zuma's …?] …  │
│ ● Ask the data   │ │                                                            │
│ How this was made│ │  You: What do players complain about in Stack Ball?        │
└──────────────────┘ │  ┌─────────────────────────────────────────────┬─────────┐ │
                     │  │ ✓ VERIFIED · Claude wrote, page checked     │ Sources │ │
                     │  │ Players' top complaint is ads: 4,812        │ S1 game │ │
                     │  │ mentions, 91% negative [S1]. …     [S2][S5] │  themes │ │
                     │  │ Caveat: reviews are the newest 10k English… │ S2 rev… │ │
                     │  │ ▸ How this was checked (3 of 3 backed)      │ games.  │ │
                     │  │ Follow-ups: [And on iOS?] [Best-rated …]    │ csv ·…  │ │
                     │  └─────────────────────────────────────────────┴─────────┘ │
                     │  [ Ask a question…                             ] [Ask] ■   │
                     └────────────────────────────────────────────────────────────┘
```

- The section goes in the sidebar after "Design choices", with its own bouncing-ball banner.
- **Labels:** icon plus word, never colour alone. The colours come from the existing theme tokens and are checked in light, dark and HUD.
- **Citation chips:** hovering or focusing one highlights its source. Each source shows its kind, title, the passage with matched words marked, and its file and row reference.
- "How this was checked" lists each statement with its number, name and wording checks.
- Keyboard and screen readers: the answer area is `aria-live`, and reduced motion is respected.
- Files: `src/rag/AskSection.jsx`, `search.js`, `verify.js`, `prompt.js`, `extractive.js`, `index.json`, plus styles appended to `styles.css`.

## Testing

- **Index:** a check script confirms the chunk counts and that no text contains "nan". Every number in `facts` must appear in that chunk's `text`.
- **Golden questions:** `src/rag/selftest.mjs`, run with plain `node`. About 30 questions, each with the passage kind and entity expected in the top 12. It also covers:
  - checker cases: a made-up number must come out not backed, and "1.2 million" must match `1200000`;
  - search-only labels;
  - out-of-scope questions that must come back **No evidence** ("Who won the 2022 World Cup?", "What is GTA V's revenue?", "How old are Bounce players?").
- **Browser:** the existing Puppeteer smoke test (scratchpad harness), in all three themes, in search-only mode. Claude mode is tested with a stub `claude.use("sample")` that returns canned replies, one of them containing a made-up number, to check that the labels and removals work. The real Claude path can only be tried on the published link.

## Delivery

- Branch `rag-assistant`. Files are left unstaged for the user's review.
- `npm run rag` rebuilds the index. The dashboard README gets a section on the assistant.
- Republishing to the existing claude.ai link (which needs the `sample` capability) happens only after the user says so.

## Calls made by Claude (not decided by the user)

- The corpus above, including the review sample size (60 per game) and leaving out raw and intermediate files.
- One Claude call per question (no separate query-rewriting call), to keep the viewer's usage and wait time down.
- Statements that are not backed are removed from the answer, not just flagged.
- Follow-ups carry the previous question's entities and the last two exchanges.
- The index loads only when the section opens.

## Left to the builder

The BM25 parameters, the thresholds (tuned on the golden questions), the stemmer and synonym details, and the exact styling within the existing design system.
