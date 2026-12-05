"""Phase 8: a local model writes a short English summary of every function, to help search.

Why: questions in plain words ("make the ball colour orange") miss code that never uses
those words (ballGrid only has 'R' and 'O'). A summary adds the everyday words.

The summaries are added ONLY to the search text (FAISS + BM25), never to what Gemini reads,
so a wrong summary can only change which chunk is found, not what the answer says.

Run: "python summarize.py" (Ollama must be running).
  TEST_ONLY = True  -> 5 chunks, printed, so you can check the quality (nothing saved)
  TEST_ONLY = False -> all method/function chunks, saved to data/chunks/summaries.json
Then rebuild the index: "python build_index.py".
"""

import hashlib
import json
import time
from langchain_core.prompts import ChatPromptTemplate
from langchain_ollama import ChatOllama
from config import CHUNKS_DIR, SUMMARY_MODEL, SUMMARY_KINDS
from cache import get_cached, save_cached

TEST_ONLY = False
TEST_SYMBOLS = ["ballGrid", "StartState:init", "PauseState:init", "Ball:jump", "Ball:render"]
SUMMARIES_FILE = CHUNKS_DIR / "summaries.json"

PROMPT = ChatPromptTemplate.from_messages([
    ("system",
     "You describe Lua functions from a 2D platformer game for a search index.\n"
     "Write 1-2 plain English sentences: what the function does, and what the player sees "
     "or what changes in the game (for example colours, menus, buttons, sounds, movement).\n"
     "Use everyday words that a new developer would search for.\n"
     "Do not copy code. Write only the sentences."),
    ("human", "{code}"),
])


def text_key(text):
    """A short fixed id for a chunk's text. If the code changes, the id changes too."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def load_summaries():
    """{text_key: summary} from summaries.json, or {} if it was never built."""
    if not SUMMARIES_FILE.exists():
        return {}
    return json.loads(SUMMARIES_FILE.read_text(encoding="utf-8"))


def summarize(llm, text):
    """One summary from the local model (cached, so a second run is instant)."""
    prompt_text = PROMPT.format(code=text)
    saved = get_cached(SUMMARY_MODEL, prompt_text)
    if saved is not None:
        return saved
    summary = (PROMPT | llm).invoke({"code": text}).text
    summary = " ".join(summary.split())                  # one line, no extra spaces
    save_cached(SUMMARY_MODEL, prompt_text, summary)
    return summary


# ---- Run: "python summarize.py" ----
if __name__ == "__main__":
    chunks = json.loads((CHUNKS_DIR / "code_chunks.json").read_text(encoding="utf-8"))
    llm = ChatOllama(model=SUMMARY_MODEL, temperature=0, reasoning=False)   # no "thinking" text

    todo = []
    for chunk in chunks:
        m = chunk["metadata"]
        if m["kind"] not in SUMMARY_KINDS:
            continue
        if TEST_ONLY and m["symbol"] not in TEST_SYMBOLS:
            continue
        todo.append(chunk)
    print("chunks to summarize:", len(todo))

    summaries = load_summaries()
    start = time.time()
    done = 0
    for chunk in todo:
        summary = summarize(llm, chunk["text"])
        summaries[text_key(chunk["text"])] = summary
        done = done + 1
        if TEST_ONLY:
            print("\n" + chunk["metadata"]["symbol"] + ":\n   " + summary)
        elif done % 25 == 0:
            print(done, "/", len(todo), "done,", round(time.time() - start), "s")
            SUMMARIES_FILE.write_text(json.dumps(summaries, indent=1), encoding="utf-8")

    if TEST_ONLY:
        print("\nTest only: nothing saved. Happy with these? Set TEST_ONLY = False and run again.")
    else:
        SUMMARIES_FILE.write_text(json.dumps(summaries, indent=1), encoding="utf-8")
        print("saved", len(summaries), "summaries in", round(time.time() - start), "s")
