# Ask the data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an "Ask the data" sidebar section to the ball-game dashboard. It answers questions only from the project's data, cites sources, and labels each answer Verified, Partially verified or No evidence.

**Architecture:** A Python script turns the processed tables, model outputs, READMEs and a review sample into text chunks (`dashboard/src/rag/index.json`). In the browser: BM25F search plus entity linking finds passages; Claude writes on the published link (`sample` capability); search-only answers are used elsewhere. Code checks every statement against its cited passages and sets the label.

**Tech Stack:** Python 3 + pandas (`.venv`), React 19 + Vite 8, plain ES modules (no new npm dependencies), `node` for self-tests, Puppeteer-core harness for the browser smoke test.

**Spec:** `docs/superpowers/specs/2026-11-27-ask-the-data-design.md`

## Global Constraints

- No new npm dependencies, no server, no API keys; the page must work with no network.
- Index ≤ 6 MB; loaded only when the Ask section first opens (dynamic `import()`).
- Labels exactly: "Verified", "Partially verified", "No evidence"; icon + word, never colour alone.
- Blank values mean "not published", never zero.
- Claude called only on an explicit Ask click; one `sample.json` call per question; handle every error code; `not_granted` → search-only for that view.
- User review before git: nothing is `git add`ed or committed. Branch `rag-assistant`.

## Review Focus

1. Out-of-scope or unknowable questions (ages, games not in data, world events) must give No evidence, never a written answer. Owner: Task 2 (retrieval threshold) and Task 3 (checker). Test: the out-of-scope golden questions.
2. Number formats Claude may rephrase (1.2M, 34%, "about 4,800") must not be flagged as made up when they match, and a number that is merely close must not pass. Owner: Task 3. Test: number-normalisation cases.
3. Non-English review text and emoji in passages must not break tokenising or rendering. Owner: Task 2. Test: a tokenise case with accents and emoji.
4. Claude reply with a malformed shape (missing claims, unknown source ids) must not crash the page and must be labelled from what survives. Owner: Task 3. Test: `verifyAnswer` with bad ids.
5. Empty or whitespace question, or a question while one is running, must not fire a call. Owner: Task 4 (UI guards), checked in the browser smoke test.

---

### Task 1: Build the index

**Files:**
- Create: `scripts/rag_index.py`
- Modify: `dashboard/package.json` (add script `"rag": "cd .. && .venv/Scripts/python -I scripts/rag_index.py"`)
- Output: `dashboard/src/rag/index.json`

**Interfaces:**
- Produces: `index.json` = `{"meta": {built, counts}, "chunks": [{id, kind, title, text, facts, ref, entities, caveat}], "entities": {normalised_name: [aliases...]}}`. `kind` ∈ game, catalogue, figure, theme, game_themes, group_themes, country, language, trend, title, model, doc, review.

- [ ] Step 1: Write the script, one builder function per source as the spec's corpus table describes. Reviews: per game up to 60 distinct reviews of 80+ characters, balanced by `model_sentiment`, ordered by helpful votes then date; split at sentence ends when over 600 characters.
- [ ] Step 2: Built-in checks at the end of the script (assert): no "nan" in any text; every numeric fact appears in its chunk's text; total size ≤ 6 MB. Print the counts per kind.
- [ ] Step 3: Run `npm run rag`. Expected: the counts print, the asserts pass, and `index.json` exists.

### Task 2: Search

**Files:** Create `dashboard/src/rag/text.js` (tokenise, stem, numbers), `dashboard/src/rag/search.js`; Test `dashboard/src/rag/selftest.mjs`

**Interfaces:**
- `tokenize(s: string) -> string[]`, `stem(w) -> string` (text.js)
- `buildIndex(data) -> Index`, `search(index, question, {prevEntities}) -> {hits: [{chunk, score, matched: string[]}], entities: string[], intent: string, enough: boolean}` (search.js)

- [ ] Step 1: Add golden questions to the self-test: about 25 in-scope questions, each with the expected kind or entity in the top 12, plus 5 out-of-scope questions expecting `enough === false`. Include the tokenise case for accents and emoji.
- [ ] Step 2: Run `node src/rag/selftest.mjs`. Expected: FAIL, the module is missing.
- [ ] Step 3: Implement BM25F (k1 1.2, b 0.75, title weight 3), entity boost, intent priors, the synonym map, diversity caps (4 reviews, 3 per kind+entity, 12 hits) and the threshold.
- [ ] Step 4: Run the self-test. Expected: the retrieval cases pass (recall@12 ≥ 90%, all out-of-scope cases pass).

### Task 3: Checking, the prompt, search-only answers

**Files:** Create `dashboard/src/rag/verify.js`, `prompt.js`, `extractive.js`; extend `selftest.mjs`

**Interfaces:**
- `extractNumbers(s) -> number[]`, `checkClaim(claim, sourcesById) -> {status: "backed"|"partial"|"unbacked", checks}`, `verifyAnswer(reply, hits, retrieval) -> {label: "verified"|"partial"|"none", claims, removed, gaps}` (verify.js)
- `buildPrompt(question, hits, history) -> string` (prompt.js)
- `extractiveAnswer(question, retrieval) -> reply-shaped object` (extractive.js), passed through `verifyAnswer`

- [ ] Step 1: Self-test cases:
  - "1.2 million" matches 1200000.
  - 0.34 matches 34%.
  - A made-up 9,999 comes out unbacked.
  - An unknown source id comes out unbacked.
  - `answerable: false` gives the label none.
  - One backed claim plus a gap gives the label partial.
  - The extractive answer for "Is Zuma's revenue known?" is not none.
- [ ] Step 2: Implement. Run the self-test. Expected: all pass.

### Task 4: The section UI

**Files:** Create `dashboard/src/rag/AskSection.jsx`; Modify `dashboard/src/App.jsx` (SECTIONS entry `["ask", "Ask the data"]` after design; render it), `dashboard/src/styles.css` (append the Ask styles); possibly `Bouncer.jsx` (banner config for the new section)

- [ ] Step 1: Use the dataviz and frontend-design skills for the visual pass. Build:
  - a thread, suggestion chips, the question box with Ask and Stop;
  - the answer card with label badge, cited statements, partly-backed underline, gaps, caveats, "How this was checked" and the removed list;
  - the sources panel with hover linking, and a mode chip;
  - lazy loading of the index with a loading state.
- [ ] Step 2: `npm run build`. Expected: the build passes.
- [ ] Step 3: Puppeteer smoke test, in three themes, in search-only mode and with a stub `sample` (one reply with a made-up number). Check for no console errors, the right labels, and that an empty question sends nothing.

### Task 5: Docs and handoff

- [ ] Update `dashboard/README.md` (a section on the assistant, `npm run rag`).
- [ ] `git status`: everything unstaged. Report to the user; republish only on their word.
