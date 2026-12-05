# How this repository fits together

Updated 2026-12-05. The graphs are Mermaid: GitHub and VS Code (with a Mermaid extension) draw them.

## The shape

```mermaid
flowchart TD
    FRONT["Front page<br/>gamestudio/index.html"]
    FRONT --> INV["Investors panel<br/>(public, to be designed)"]
    FRONT --> PROJ["Projects panel<br/>project password, then team password"]
    PROJ --> DEV["Developer side<br/>Inflate Code Assistant"]
    PROJ --> BIZ["Business side<br/>market dashboard + Ask the data"]

    DEV --- D["developer/<br/>Inflate game + RAG → React chat page"]
    BIZ --- B["business/<br/>data → HPC models → React dashboard"]
```

```
Rag_Codebase_Project/
├── gamestudio/    the website and its server (front page, Investors, Projects sign-in)
├── business/      the business side: data → HPC models → React dashboard
├── developer/     the developer side: Inflate (game_project/), the RAG, its React page (app/)
├── docs/          GameStudio design notes
└── .env           the one Gemini key both sides use (git-ignored)
```

The repository has two sections, and each will get its own CI pipeline:

| Section | Folders | What it is |
|---|---|---|
| **GameStudio** | `gamestudio/` + `business/` | The website: the front page, the Investors panel, and the Projects panel with its developer and business sides. |
| **Developer** | `developer/` | **Inflate**, a LÖVE 11.3 platformer in Lua, and the **Inflate Code Assistant**, a RAG that answers questions about its code. Opened from GameStudio's developer side. |

## 1. Front page

`python gamestudio/server/serve.py` starts the site at `http://localhost:8000`. It uses only the Python standard library and only listens on this computer.

| File | Job |
|---|---|
| `index.html`, `main.js`, `covers.js`, `styles.css` | The front page: the genre cover wall and the tiles leading to Investors and Projects. |
| `server/serve.py` | Starts the server. |
| `server/gate.py` | Decides who sees what: public files, sign-in, sessions and the team spaces. |

## 2. Investors panel

Public, with no password. Its content is still to be designed.

## 3. Projects panel

```mermaid
flowchart LR
    V["Visitor"] --> P1["Step 1: project password<br/>(shared by the project's two teams)"]
    P1 --> P2["Step 2: team password"]
    P2 -->|developer| DEV["Developer side"]
    P2 -->|business| BIZ["Business side"]
    M["manage.py"] --> PW[("server/data/projects.json<br/>hashed passwords, git-ignored")]
    PW --> P1
```

- Each project has three passwords: a project password and one per team. A team password only works inside its own project.
- `server/manage.py` adds, lists and removes projects: `python gamestudio/server/manage.py demo` makes two demo projects.
- Sessions are HttpOnly, SameSite=Strict cookies. Wrong passwords lock out after a few tries.

### 3a. Developer side = `developer/`

The server serves `developer/app/dist/` (the React chat page) to developer teams only. Questions go to `/workspace/developer/ask`, and the server passes them to `developer/worker.py`. That worker runs the RAG and stays running, so the index loads once. Section 4 has the details, and `developer/README.md` has the set-up.

### 3b. Business side = `business/`

```mermaid
flowchart LR
    SRC(["Store data, reviews, trends"]) --> SC["business/scripts<br/>collect and clean"]
    SC --> D[("business/data/processed")]
    D --> H["business/hpc<br/>sentiment, themes, success models<br/>(Plaksha HPC)"]
    H --> MO[("business/data/model_outputs")]
    D --> DASH["business/dashboard<br/>React + Vite, npm run build → dist/"]
    MO --> DASH
    DASH --> ASK["Ask the data<br/>classify (Pydantic) → hybrid search<br/>→ Gemini agent → verify, or source rows"]
    PY["business/ask (Python)<br/>plan.py: QuestionPlan<br/>sources.py: rows from the files"] --> ASK
    D --> PY
```

The server serves `business/dashboard/dist/` to business teams only. When someone asks a question, `server/agent.py` runs `business/dashboard/src/rag/agent/cli.mjs` with Node. That program runs `agent/ask.js`, the same code the evals run:

```mermaid
flowchart TD
    Q(["Question + last turns<br/>(+ card ids the last answer cited)"]) --> C["Classify: Gemini fills a Pydantic QuestionPlan<br/>business/ask/plan.py (word rules if Gemini fails)"]
    C -->|show_sources| SS["Hybrid search for what to show<br/>(or the last answer's cards)"]
    SS --> ROWS["sources.py reads the exact rows from the data files<br/>and checks the card's numbers are in them (no AI)"]
    C -->|out_of_scope| OOS{"Does the search<br/>find this data?"}
    OOS -->|no| REF["Refused"]
    OOS -->|yes| A1
    C -->|answer| A1["Hybrid search: BM25 + MiniLM embeddings, merged with RRF<br/>→ Gemini agent (can search again, rank games) → answer"]
    A1 --> V1{"verify.js: every statement<br/>backed by its cited passages?"}
    V1 -->|Verified| OUT(["Answer with its label and sources"])
    V1 -->|Partial / No evidence| A2["Second try: BM25 passages<br/>→ Gemini agent → answer → verify.js"]
    A2 --> PICK["Keep the better-checked answer<br/>(a tie keeps the hybrid one)"]
    PICK --> OUT
```

- **Hybrid search** (`search.js`, `dense.js`): every card is embedded once on the machine with `all-MiniLM-L6-v2` (`npm run embed`, `src/rag/vectors/`; no API). BM25 and the dense ranking are merged with Reciprocal Rank Fusion; the dense list counts 0.3 next to BM25's 1 and is scored with the same entity match and intent priors. Follow-ups and indexes without matching vectors use BM25 alone. The browser page uses BM25 alone.
- **Evidence gate**: before Gemini answers, the search says whether its passages cover the question's key words (opinion verbs such as "find" or "think" don't count). If not, Gemini is told to search again in the data's own words.
- **Checking** (`verify.js`): numbers, names and wording of each statement must be in the passages it cites. The label (Verified, Partial, No evidence) comes from this check, never from the model.
- **Second try**: the two searches order passages differently and Gemini fails on different questions with each, so an answer that is not Verified is written again from BM25's passages and the better-checked one is kept. The check needs no answer key, so this works on new questions. It runs on about 30% of questions.
- **Gemini calls**: one to classify, then about one per answer (1.35 on average with the second try). Search, embeddings, checking and source rows run locally.

**Evals** (`business/dashboard/src/rag/eval/`): `golden.mjs` holds 171 questions written from the data (132 dev, 39 test) with gold cards, required facts and source files; `npm run eval:golden -- --search | --classify | --agent | --baseline` scores retrieval (Hit@k, MRR, nDCG, recall), the classifier, end-to-end answers (verified, facts stated, gold card cited, source rows, refusals) and plain Gemini with no data. The older 124-question set (`npm run eval`) is the regression check. Results and every change made from them are in `golden_log.md`. On dev, end to end: 83.3% of answers fully verified and 90.6% state all required facts (plain Gemini: 28.3%); out-of-scope questions are refused 100%.

## 4. Inside `developer/`

```mermaid
flowchart LR
    GAME["game_project/<br/>Inflate (Lua, LÖVE 11.3)"] --> IDX["rebuild.py<br/>code chunks + LÖVE doc chunks<br/>→ FAISS + BM25 index (data/)"]
    DOCS["documents/<br/>LÖVE wiki PDFs"] --> IDX
    PAGE["app/ (React)<br/>chat, sources, snippets,<br/>Run in game, session numbers"] -->|"/workspace/developer/ask, /run"| SRV["GameStudio server<br/>rag_worker.py"]
    SRV -->|"one JSON line"| W["worker.py<br/>(kept running)"]
    IDX --> RAG
    W --> RAG["rag.py<br/>question → plan → search or agent<br/>→ Gemini answer → Python checks"]
    W -->|"Run in game"| SB["sandbox.py<br/>runs a patched copy of the game"]
    EV["eval/, eval_*.py, checks/"] --> RAG
```

- **Inflate:** `main.lua` loads `src/Dependencies.lua`, which loads everything else: the art and sound (generated in code), the world, the game states, the ball and enemy states, and 15 levels.
- **The RAG assistant** explains, finds, shows and writes Inflate code:
  - every answer cites a file and its lines, or a PDF page;
  - Python checks that every name it mentions is real;
  - new code must parse as Lua, and can be run in a copy of the game.

## 5. Tests (what CI will run)

| Pipeline | Runs when this changes | Commands |
|---|---|---|
| **GameStudio** | `gamestudio/**`, `business/**` | `python -m unittest discover -s gamestudio/server/tests` · `node --test "gamestudio/test/*.test.cjs"` · in `business/dashboard`: `npm ci`, `npm run agent:test`, `npm run eval:test` (includes the golden set), `npm run build` · in `business`: `python -m unittest discover -s ask/tests` |
| **Developer** | `developer/**` | Lua lint + a `.love` build · in `developer/`: `python -m unittest discover -s tests`, `python -m checks.check_lua_parse`, `python rebuild.py` · in `developer/app`: `npm ci`, `npm test`, `npm run build` |
| Manual only | when you press the button | The evals that call Gemini: `npm run eval`, `eval_search.py`, `eval_answers.py` |

## 6. Secret and generated files (git ignores them)

| Path | Made by |
|---|---|
| `.env`, `business/.env` | You: the Gemini key |
| `gamestudio/server/data/` | `manage.py` |
| `business/dashboard/dist/`, `developer/app/dist/`, `node_modules/` | `npm install`, `npm run build` |
| `developer/data/`, `developer/cache/`, `developer/.venv/` | The RAG index build, its answer cache, and its Python packages |
