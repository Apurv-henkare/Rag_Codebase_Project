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

Until it is built, the Product space says how to build it. Every project's product team sees this same dashboard for now. The Developer space is still a placeholder.

### Ask the data with Gemini

The dashboard's Ask section is answered by a Gemini agent when this server can run it: Node.js installed, and `GEMINI_API_KEY` in the `.env` file at the repo root or in `business/.env` (git ignores both):

```
GEMINI_API_KEY=your-key-here
```

The server says at start-up whether the agent is on. A key added later is picked up within 30 seconds. Without one, Ask is search-only.

- The browser posts the question to `/workspace/ask` (product sessions only, same site, JSON, 16 KB at most). The server starts `business/dashboard/src/rag/agent/cli.mjs` with Node for that question and returns its checked answer. The key is read by that program and is never sent to the browser.
- Each question's passages are sent to Google.
- Each session may ask 30 questions in 10 minutes. Two questions are answered at once, and one gets 90 seconds.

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
- Only the landing page's own files are served. Server code, tests and password data never are.

## Tests

```
python -m unittest discover -s gamestudio/server/tests
node --test "gamestudio/test/*.test.cjs"
```

## Before running it anywhere but your own computer

- Put it behind HTTPS and add `Secure` to the cookie in `gate.py`.
- The wrong-password limit counts per address. Behind a proxy, every visitor shares one address, so pass the real address through first.
