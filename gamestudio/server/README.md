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
