"""All settings for the Inflate RAG project, in one place.

Other files import from here, e.g.:  from config import CODE_DIR, TOP_K
Run "python config.py" to check that folders and the API key are found.
"""

import os
import shutil
from pathlib import Path
from dotenv import load_dotenv

# ---- Folders ----
PROJECT_DIR = Path(__file__).parent          # the folder this file is in
CODE_DIR    = PROJECT_DIR / "game_project"   # Inflate's Lua source code
DOCS_DIR    = PROJECT_DIR / "documents"      # the LÖVE (Love2D) wiki PDFs
DATA_DIR    = PROJECT_DIR / "data"
CHUNKS_DIR  = DATA_DIR / "chunks"            # chunks saved as JSON (Phase 1)
INDEX_DIR   = DATA_DIR / "index"             # FAISS + BM25 indexes (Phase 3)
EVAL_DIR    = PROJECT_DIR / "eval"           # test set + results (Phase 2, 6)
CACHE_DIR   = PROJECT_DIR / "cache"          # SQLite cache (step 0.5)

SKIP_PDFS = ["injection.pdf", "vv2.pdf"]     # PDFs in documents/ that are not Love2D docs
# ---- Secret key (read from .env, never written in code) ----
REPO_DIR = PROJECT_DIR.parent                # the repo root: GameStudio and the developer side share its .env
load_dotenv(PROJECT_DIR / ".env")            # developer/.env, if you keep a separate one (it wins)
load_dotenv(REPO_DIR / ".env")               # otherwise the shared .env at the repo root
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

# ---- Models ----
GEMINI_MODEL    = "gemini-3.1-flash-lite"    # the LLM (checked in step 0.5)
GEMINI_TIMEOUT     = 60    # seconds before one Gemini request is given up
GEMINI_MAX_RETRIES = 2     # how many times a failed / timed-out request is tried again
TEMPERATURE     = 0                         # 0 = same question gives same answer (needed for caching + evals)
EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L6-v2"   # local, free, 384 numbers per chunk

# ---- Chunking (Phase 1) ----
DOC_CHUNK_SIZE    = 1000   # max characters per doc chunk (embedding model reads ~256 tokens ≈ 1000 chars)
DOC_CHUNK_OVERLAP = 150    # characters repeated between neighbour chunks so a sentence isn't cut in half
CODE_CHUNK_MAX_LINES = 60  # longer functions / code blocks are cut into parts of at most 60 lines

# ---- Search (Phase 3) ----
TOP_K            = 5       # chunks sent to the LLM when searching one index
TOP_K_PER_SOURCE = 3       # chunks from EACH index when search_in = "both"
SEARCH_CANDIDATES = 20     # how many chunks FAISS and BM25 each return before the RRF merge
RRF_K            = 60      # RRF formula: score = 1 / (60 + rank)

# ---- Chunk summaries (Phase 8, summarize.py) ----
USE_SUMMARIES = True                     # False = search code chunks without summaries (the old way)
SUMMARY_MODEL = "qwen3.5:4b"             # local model through Ollama (free, no API calls)
SUMMARY_KINDS = ["method", "function"]   # only these chunks get a summary

# ---- Agentic search (Phase 9, agent.py) ----
USE_AGENT           = True           # False = only the normal one-pass search (the old way)
AGENT_MODE          = "always"       # "always"   = every code question is searched by the agent
                                     # "fallback" = the agent runs only when the normal code answer fails
                                     #              (uses far fewer API calls)
AGENT_MODEL         = "gemini-3.5-flash"   # one step up from Flash-Lite, only for the agent (llama3.1:8b and qwen 4b were too weak)
                                     # explores the code. A "gemini-..." name = Gemini API (cached);
                                     # any other name, e.g. "qwen3.5:4b" = local model through Ollama (free,
                                     # but too weak in the first test: picked wrong functions, stopped early)
AGENT_CONTEXT       = 16384          # tokens the local model can read at once (Ollama's default is too small)
MAX_AGENT_STEPS     = 7              # rounds of tool use before the agent is stopped (a safety cap; an estimate)
MAX_AGENT_SOURCES   = 5              # chunks the agent may keep (same as TOP_K, so the eval is fair)
MAX_READ_FILE_LINES = 120            # read_file only opens small files

# ---- Answer checks (Phase 4-5) ----
MAX_RETRIES        = 1     # if Python checks fail, ask the LLM once more, then give up
MAX_SNIPPETS_SHOWN = 5     # max code snippets shown under an answer

# ---- Run in game (Phase 8, sandbox.py) ----
LOVE_EXE        = Path("C:/Program Files/LOVE/lovec.exe")   # lovec = the engine that also prints errors as text
GAME_TIME_LIMIT = 120      # seconds a test game may run before it is closed (stops endless loops)

# ---- Run in the browser (love.js, sandbox.build_for_browser) ----
RUN_MODE      = "browser"                    # "browser" = build with love.js and play in a browser tab
                                             # "window"  = open the copy with LOVE_EXE (the old way, needs a screen)
GAME_TEMPLATE = PROJECT_DIR / "game"         # index.html + love.js + love.wasm (the engine, never changes)
PLAY_DIR      = PROJECT_DIR / "play"         # one folder per Run: play/<answer id>/ (git-ignored)
LOVEJS_CMD    = shutil.which("love.js.cmd") or shutil.which("love.js")   # love.js 11.4.1 (npm install -g love.js@11.4.1)
LOVEJS_MEMORY = 31457280                     # 30 MB for the game, the same as the released web version
BUILD_TIME_LIMIT = 120                       # seconds a love.js build may take
KEEP_PLAY_BUILDS = 10                        # older play/ folders are deleted
PLAY_HOST     = os.getenv("PLAY_HOST", "127.0.0.1")   # the small game file server listens only on this computer
PLAY_PORT     = 8600                         # (in Docker: PLAY_HOST=0.0.0.0, and the port is published as 127.0.0.1:8600)

# ---- Fixed replies ----
NOT_FOUND    = "I couldn't find that."
NOT_RELIABLE = "I couldn't answer this reliably."
OUT_OF_SCOPE = "I only write code for the Inflate project."
HELP_TEXT    = "Ask me about the Inflate game code or the LÖVE docs."


# ---- Self-check: run "python config.py" ----
if __name__ == "__main__":
    for name, path in [("CODE_DIR", CODE_DIR), ("DOCS_DIR", DOCS_DIR)]:
        status = "exists" if path.exists() else "MISSING"
        print(f"{name}: {path}  [{status}]")

    if GEMINI_API_KEY:
        print(f"GEMINI_API_KEY: set ({len(GEMINI_API_KEY)} characters)")
    else:
        print("GEMINI_API_KEY: NOT SET - check your .env file")
