# GameStudio server

Serves the landing page, plus the two-password sign-in behind **Projects**.

## Start

```
python gamestudio/server/serve.py
```

Then open http://localhost:8000. Only this computer can reach it (use `--host` and `--port` to change that). Python 3.10 or newer, with no packages to install.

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
