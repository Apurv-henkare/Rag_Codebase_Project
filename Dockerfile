# GameStudio in one container: the site and sign-in (gamestudio/server), Ask the data (Node agent +
# business Python helper) and the code assistant (developer RAG + love.js for Run in game).
# Build and start with:  docker compose up --build        (see DOCKER.md)
# Running without Docker (python gamestudio/server/serve.py) is unchanged.

FROM node:24-trixie-slim AS node

FROM python:3.14-slim-trixie

# Node 24 from the official image: the dashboard's agent, the two React builds and love.js
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && npm install -g love.js@11.4.1

ENV PYTHONUNBUFFERED=1 \
    PYTHONUTF8=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/opt/hf-cache \
    PLAY_HOST=0.0.0.0
WORKDIR /app

# Python packages first (they change rarely, so Docker reuses this step).
# Developer RAG: CPU-only torch, as in CI (the default wheel brings CUDA libraries a container can't use).
COPY developer/requirements.txt developer/requirements.txt
RUN pip install --extra-index-url https://download.pytorch.org/whl/cpu -r developer/requirements.txt
# Ask the data starts business/.venv's Python for the classifier and source rows
COPY business/ask/requirements.txt business/ask/requirements.txt
RUN python -m venv business/.venv && business/.venv/bin/pip install -r business/ask/requirements.txt

# Node packages
COPY business/dashboard/package.json business/dashboard/package-lock.json business/dashboard/
RUN cd business/dashboard && npm ci
COPY developer/app/package.json developer/app/package-lock.json developer/app/
RUN cd developer/app && npm ci

# The project itself (.dockerignore keeps out secrets, caches and large unused data)
COPY . .

# Build the two pages, the developer search index (no Gemini call, as in CI), and download the two
# local embedding models now, so the first question doesn't wait for them.
RUN cd business/dashboard && npm run build \
 && cd /app/developer/app && npm run build \
 && cd /app/developer && python rebuild.py \
 && cd /app/business/dashboard && node -e "import('./src/rag/dense.js').then((m) => m.loadEmbedder())"

# 8000: the site. 8600: Run in game's game files (the game opens at http://127.0.0.1:8600/...)
EXPOSE 8000 8600
CMD ["python", "gamestudio/server/serve.py", "--host", "0.0.0.0", "--port", "8000"]
