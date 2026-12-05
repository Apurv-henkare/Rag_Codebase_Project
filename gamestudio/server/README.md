# GameStudio server

Serves the landing page, plus the two-password sign-in behind **Projects**.

## Start

```
python gamestudio/server/serve.py
```

Then open http://localhost:8000. Only this computer can reach it (use `--host` and `--port` to change that). Python 3.10 or newer, with no packages to install.

If it says the port is already in use, GameStudio is probably running in another window: stop it there with Ctrl+C, or use `--port 9000`.

## The product dashboard

The correct product team password opens the ball-game dashboard from `business/dashboard`, under a slim GameStudio bar with Sign out. The server sends its files only to product sessions, at `/workspace/dashboard/`. Developers and anyone not signed in are sent away.

Build it once, and again whenever the dashboard changes:

```
cd business/dashboard
npm install
npm run build
```

Until it is built, the Product space says how to build it. Every project's product team sees this same dashboard for now.

### Ask the data with Gemini

The dashboard's Ask section is answered by a Gemini agent when this server can run it: Node.js installed, and `GEMINI_API_KEY` in the `.env` file at the repo root or in `business/.env` (git ignores both):

```
GEMINI_API_KEY=your-key-here
```

The server says at start-up whether the agent is on. A key added later is picked up within 30 seconds. Without one, Ask is search-only.

- The browser posts the question to `/workspace/ask` (product sessions only, same site, JSON, 16 KB at most), with the last two turns, their entities and the card ids the previous answer cited (`prevIds`, for "where does that come from?"). The server starts `business/dashboard/src/rag/agent/cli.mjs` with Node for that question and returns its reply. The key is read by that program and is never sent to the browser.
- That program first sorts the question with a Pydantic schema (`business/ask/plan.py`, run with `business/.venv`'s Python): **answer** (the agent writes a checked answer), **show_sources** (the exact rows behind the matching cards, read from the data files on this machine; no AI writes them) or **out_of_scope** (refused). It searches with hybrid search (BM25 plus local embeddings) when `business/dashboard/src/rag/vectors/` matches the index. Without the Python environment, every question is an answer, as before.
- Each question's passages are sent to Google.
- Each session may ask 30 questions in 10 minutes. Two questions are answered at once, and one gets 90 seconds.

## The developer code assistant

The correct developer team password opens the **Inflate Code Assistant** from `developer/app`, under the same slim GameStudio bar. Its files are sent only to developer sessions, at `/workspace/developer/`. See `developer/README.md` to set it up (a Python venv, the index, and `npm run build`). Until it is built, the Developer space says how to build it.

- The browser posts a question to `/workspace/developer/ask`, or an answer's id to `/workspace/developer/run` (developer sessions only, same site, JSON, 16 KB at most).
- The server passes it to the RAG worker, `developer/worker.py`. The worker is started on the first developer request with `developer/.venv`'s Python (or this server's Python if there is no venv), and kept running so the index loads once.
- It answers one request at a time; another one meanwhile is told the assistant is busy. A question gets 5 minutes, and Run in game gets 10 (the game, one repair, the fixed game). A stuck worker is stopped and started again on the next request.
- Each session may send 30 requests in 10 minutes. Questions and their search results are sent to Google (Gemini).
- **Run in game** opens the game window on the computer running this server.

## Projects and passwords

Each project has three passwords:

- **Project password:** shared by the project's developers and its product team. Step 1, which decides the project.
- **Developer team password** and **product team password:** step 2, which decides the team's space.

A team password only works inside its own project, and every password must be different.

```
python gamestudio/server/manage.py list
python gamestudio/server/manage.py add "Project 3"       asks for the three passwords
python gamestudio/server/manage.py remove "Project 3"    its teams are signed out at once
python gamestudio/server/manage.py demo                  Project 1 and 2 with new random passwords
```

Passwords are stored salted and hashed in `gamestudio/server/data/projects.json`, which git ignores. A running server picks up changes straight away.

## How it keeps teams apart

- Each step is only a password box. There is no list of projects, so a team never sees what other projects exist.
- Every team uses the same address, `/workspace`. The sign-in decides what it shows, so there is no address to guess.
- After 5 wrong passwords, the person waits a minute. A sign-in lasts until the browser closes, Sign out, or 12 hours.
- Only the landing page's own files are served, plus each team's built app to that team. Server code, tests and password data never are.

## Tests

```
python -m unittest discover -s gamestudio/server/tests
node --test "gamestudio/test/*.test.cjs"
```

The developer side has its own tests: see `developer/README.md`.

## Before running it anywhere but your own computer

- Put it behind HTTPS and add `Secure` to the cookie in `gate.py`.
- The wrong-password limit counts per address. Behind a proxy, every visitor shares one address, so pass the real address through first.
