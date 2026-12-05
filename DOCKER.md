# Running GameStudio with Docker

Docker runs the whole project in one container: the site and sign-in, Ask the data and the code
assistant with Run in game. Nobody needs Python, Node, love.js or the virtual environments on their own
computer, only [Docker Desktop](https://www.docker.com/products/docker-desktop/).

Running without Docker (`python gamestudio/server/serve.py`) works exactly as before.

## Start

From the repo folder:

```powershell
docker compose up --build
```

Then open http://localhost:8000. Stop it with Ctrl+C.

The first build takes a while (it downloads torch and builds the developer search index), and the
image is a few GB. Later builds reuse the slow steps unless a requirements or package file changed.

## What it uses from your folder

- **`.env`** (repo root): the Gemini key, `GEMINI_API_KEY=...`. It is read when the container starts
  and is never built into the image. Without it, Ask the data is search-only and the code assistant
  can't answer.
- **`gamestudio/server/data/`**: projects and passwords, the same ones as without Docker. Manage them
  from the container while it runs:

  ```powershell
  docker compose exec gamestudio python gamestudio/server/manage.py add "Project 1"
  ```

Code changes need a rebuild: `docker compose up --build`.

## Differences from running without Docker

- **Run in game** builds the game for the browser (`RUN_MODE = "browser"`, the default). The "window"
  mode can't work in a container: there is no screen for the LÖVE window.
- The site and the game tab are reachable from this computer only (`127.0.0.1`), as without Docker.
- Gemini answer caches are kept in Docker volumes across restarts. `docker compose down -v` deletes
  them.
- The image leaves out data the running site doesn't use: `business/data/raw`,
  `business/models/sentiment` and `gamestudio/market` (see `.dockerignore`).
