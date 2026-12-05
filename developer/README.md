# Developer side

Everything the developers use, in one folder: **Inflate** (the game) and the **Inflate Code Assistant**, a RAG that explains, finds, shows and writes Inflate code, citing the game code and the LÖVE docs.

Developers open it in GameStudio: Projects, the project password, then the **developer** team password.

| Folder or file | What it is |
|---|---|
| `game_project/` | Inflate, a LÖVE 11.3 platformer in Lua |
| `documents/` | The LÖVE wiki as PDFs (the docs the assistant searches) |
| `app/` | The chat page (React + Vite), served by the GameStudio server |
| `worker.py` | Runs the RAG for the GameStudio server (one question at a time) |
| `rag.py`, `planner.py`, `search.py`, `agent.py`, `answer.py`, `verify.py`, `code_check.py` | The RAG: plan, search, agent, answer, checks |
| `sandbox.py` | **Run in game**: runs new code in a copy of the game |
| `rebuild.py` and `load_code.py`, `load_docs.py`, `build_symbols.py`, `build_index.py`, `summarize.py` | Build the search index |
| `config.py` | Every setting, and every path (all relative to this folder) |
| `eval/`, `eval_*.py`, `baseline.py`, `checks/` | Evals and checks |
| `tests/` | Tests for `worker.py` |
| `notes/`, `plan2.md`, `project_description.md` | Theory notes, the plan and the project description |

## Set up once

From this folder (`developer/`):

```
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python rebuild.py
cd app
npm install
npm run build
```

- The GameStudio server runs the RAG with `developer/.venv`'s Python when it exists.
- The Gemini key goes in the `.env` file at the **repo root**, the same one GameStudio uses: `GEMINI_API_KEY=your-key-here`. A `developer/.env` also works and wins.
- `rebuild.py` builds `data/` (the index). Run it again whenever the game code or the docs change: the page says when the index is out of date.
- **Run in game** needs LÖVE at the `LOVE_EXE` path in `config.py`. The game window opens on the computer running the server.

## Start

```
python gamestudio/server/serve.py        (from the repo root)
```

Then open http://localhost:8000, choose Projects, and sign in as a developer. The RAG starts on the first visit: the first question takes longer while it loads the index.

## How a question travels

```
browser (app/)  →  POST /workspace/developer/ask  →  GameStudio server (developer sessions only, 30 requests / 10 min)
                →  worker.py (started once, kept running)  →  rag.ask()  →  the answer, sources, snippets and numbers
Run in game     →  POST /workspace/developer/run  →  worker.py  →  sandbox.run_in_game()  (+ one self-repair on a crash)
```

The worker keeps each runnable answer's sources, so the page sends only the answer's id to run it: the browser never sends code to run.

## Tests

```
.venv\Scripts\python -m unittest discover -s tests      (from developer/)
cd app && npm test
```

The command-line tools work as before, from this folder: `python rag.py`, `python eval_answers.py`, `python sandbox.py`, `python agent.py`.
