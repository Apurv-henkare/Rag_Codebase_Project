# How this repository fits together

Updated 2026-12-05. The graphs are Mermaid: GitHub and VS Code (with a Mermaid extension) draw them.

## The shape

```mermaid
flowchart TD
    FRONT["Front page<br/>gamestudio/index.html"]
    FRONT --> INV["Investors panel<br/>(public, to be designed)"]
    FRONT --> PROJ["Projects panel<br/>project password, then team password"]
    PROJ --> DEV["Developer side<br/>game code and dev tools"]
    PROJ --> BIZ["Business side<br/>market dashboard + Ask the data"]

    DEV -. "today: still at the repo root,<br/>moves in later" .- GP["game_project<br/>Inflate game + Inflate RAG assistant"]
    BIZ --- B["business/<br/>data → HPC models → React dashboard"]
```

The repository has two sections, and each will get its own CI pipeline:

| Section | Folders | What it is |
|---|---|---|
| **GameStudio** | `gamestudio/` + `business/` | The website: the front page, the Investors panel, and the Projects panel with its developer and business sides. |
| **game_project** | `game_project/` + every file at the repo root | **Inflate**, a LÖVE 11.3 platformer in Lua, and the **Inflate RAG assistant** that answers questions about its code. It will later move into GameStudio's developer side. |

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

### 3a. Developer side

A placeholder today. This is where game_project, the Inflate game and its RAG assistant, will live.

### 3b. Business side = `business/`

```mermaid
flowchart LR
    SRC(["Store data, reviews, trends"]) --> SC["business/scripts<br/>collect and clean"]
    SC --> D[("business/data/processed")]
    D --> H["business/hpc<br/>sentiment, themes, success models<br/>(Plaksha HPC)"]
    H --> MO[("business/data/model_outputs")]
    D --> DASH["business/dashboard<br/>React + Vite, npm run build → dist/"]
    MO --> DASH
    DASH --> ASK["Ask the data<br/>search → Gemini agent → verify"]
```

The server serves `business/dashboard/dist/` to business teams only. When someone asks a question, `server/agent.py` runs `business/dashboard/src/rag/agent/cli.mjs` with Node. That program calls Gemini, and every statement in the answer is checked against its sources.

## 4. game_project (moves to the developer side later)

```mermaid
flowchart LR
    GAME["game_project/<br/>Inflate (Lua, LÖVE 11.3)"] --> IDX["rebuild.py<br/>code chunks + LÖVE doc chunks<br/>→ FAISS + BM25 index"]
    DOCS["documents/<br/>LÖVE wiki PDFs"] --> IDX
    IDX --> APP["app.py (Streamlit)<br/>question → plan → search or agent<br/>→ Gemini answer → Python checks"]
    APP -->|"Run in game"| SB["sandbox.py<br/>runs a patched copy of the game"]
    EV["eval/, eval_*.py, checks/"] --> APP
```

- **Inflate:** `main.lua` loads `src/Dependencies.lua`, which loads everything else: the art and sound (generated in code), the world, the game states, the ball and enemy states, and 15 levels.
- **The RAG assistant** explains, finds, shows and writes Inflate code:
  - every answer cites a file and its lines, or a PDF page;
  - Python checks that every name it mentions is real;
  - new code must parse as Lua, and can be run in a copy of the game.

## 5. Tests (what CI will run)

| Pipeline | Runs when this changes | Commands |
|---|---|---|
| **GameStudio** | `gamestudio/**`, `business/**` | `python -m unittest discover -s gamestudio/server/tests` · `node --test "gamestudio/test/*.test.cjs"` · in `business/dashboard`: `npm ci`, `npm run agent:test`, `npm run eval:test`, `npm run build` |
| **game_project** | `game_project/**`, `documents/**`, root files | Lua lint + a `.love` build · `python checks/check_lua_parse.py` · `python rebuild.py` |
| Manual only | when you press the button | The evals that call Gemini: `npm run eval`, `eval_search.py`, `eval_answers.py` |

## 6. Secret and generated files (git ignores them)

| Path | Made by |
|---|---|
| `.env`, `business/.env` | You: the Gemini key |
| `gamestudio/server/data/` | `manage.py` |
| `business/dashboard/dist/`, `node_modules/` | `npm install`, `npm run build` |
| `data/`, `cache/` | The RAG index build and its answer cache |
