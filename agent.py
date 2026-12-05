"""Phase 9: agentic search for code questions.

A model (AGENT_MODEL: Gemini, or a local model through Ollama) explores the code like a developer,
with 3 tools:
  search_code(words)   our normal hybrid search (BM25 + FAISS + RRF) -> a short top-5 list (nothing kept)
  read_function(name)  one function's AST chunk(s), by name -> KEPT in the basket
  read_file(path)      a whole small file as one chunk     -> KEPT in the basket
The basket (at most MAX_AGENT_SOURCES chunks) becomes the sources. Gemini still writes the answer,
and all the normal checks run on it.

Try it: "python agent.py". It prints every step. With Gemini: about 2-6 API calls per question
the first time, 0 after that (cached).
"""

import warnings
from langchain_core.load import dumps, loads
from langchain_core.messages import HumanMessage, SystemMessage, ToolMessage
from langchain_core.tools import tool
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_ollama import ChatOllama
from search import search, get_loaded
from cache import get_cached, save_cached
from config import (CODE_DIR, AGENT_MODEL, AGENT_CONTEXT, MAX_AGENT_STEPS, MAX_AGENT_SOURCES,
                    MAX_READ_FILE_LINES, GEMINI_API_KEY, GEMINI_TIMEOUT, GEMINI_MAX_RETRIES)

SYSTEM = ("You explore the Lua code of Inflate, a 2D platformer game, to find the code that a question needs.\n"
          "You cannot see any code until you use the tools.\n"
          "1. search_code with a few keywords to find candidate functions.\n"
          "2. read_function on the ones that look right. Only read code is kept for the answer.\n"
          "3. If that code calls another function you need (for example Sprites.ballFrame), read it too.\n"
          "4. If colours, letters or settings come from a small data file, read it with read_file.\n"
          "If a search finds nothing useful, search again with different words.\n"
          "When you have the code the answer needs, stop: reply with one short sentence, and no tool call.")

BASKET = []          # the chunks kept during one explore() run

warnings.filterwarnings("ignore", message="The function `loads` is in beta")   # a harmless LangChain notice


def short_summary(chunk):
    """One line about a chunk for the search list: its summary, or else its first code line."""
    lines = chunk["search_text"].split("\n")
    if len(lines) > 1 and lines[1].startswith("Summary: "):
        return lines[1][len("Summary: "):][:150]
    if len(lines) > 1:
        return lines[1].strip()[:150]
    return ""


def find_chunks(name):
    """The chunk(s) of a function and a note. Tries 3 ways:
    1. the exact name ('Ball:jump'; a long function has several parts)
    2. a short method name ('playBounce' -> 'Ball:playBounce')
    3. a nested function ('shine' is inside ballGrid -> the ballGrid chunk)"""
    chunks = get_loaded("code")["chunks"]
    name = name.strip().strip("()`'\"")

    found = []
    for chunk in chunks:
        if chunk["metadata"]["symbol"] == name:
            found.append(chunk)
    if found:
        return found, ""

    # 'Palette:set' and 'Palette.set' are easy to mix up: try the other one
    if ":" in name:
        other = name.replace(":", ".")
    else:
        other = name.replace(".", ":")
    if other != name:
        for chunk in chunks:
            if chunk["metadata"]["symbol"] == other:
                found.append(chunk)
        if found:
            return found, "(" + name + " is written " + other + ")\n"

    for chunk in chunks:
        symbol = chunk["metadata"]["symbol"]
        if symbol.endswith(":" + name) or symbol.endswith("." + name):
            parts, note = find_chunks(symbol)
            return parts, "(" + name + " is " + symbol + ")\n"

    for chunk in chunks:
        if chunk["metadata"]["kind"] in ("method", "function") and ("function " + name + "(") in chunk["text"]:
            parent = chunk["metadata"]["symbol"]
            parts, note = find_chunks(parent)
            return parts, ("Note: " + name + " is a nested function inside " + parent
                           + ". To change it, rewrite the whole " + parent + ".\n")
    return [], ""


def functions_in(path):
    """The function names in one file (from its chunks), so a refused big file still gives clues."""
    names = []
    for chunk in get_loaded("code")["chunks"]:
        m = chunk["metadata"]
        if m["file"] == path and m["symbol"] != "" and m["symbol"] not in names:
            names.append(m["symbol"])
    return ", ".join(names)


def keep(chunks):
    """Put chunks in the basket (no doubles, at most MAX_AGENT_SOURCES). Returns a note when it is full."""
    for chunk in chunks:
        if chunk in BASKET:
            continue
        if len(BASKET) == MAX_AGENT_SOURCES:
            return "\n(The basket is full, so this was not kept. Stop now.)"
        BASKET.append(chunk)
    return ""


@tool
def search_code(words: str) -> str:
    """Search the game code with a few keywords. Returns the 5 best matching functions:
    name, file and a short summary. Nothing is kept: use read_function on the ones you need."""
    lines = []
    for chunk in search(words, "code"):                    # BM25 + FAISS + RRF, top 5
        m = chunk["metadata"]
        name = m["symbol"]
        if name == "":
            name = "(" + m["kind"] + ")"
        lines.append("- " + name + " | " + m["file"] + " | " + short_summary(chunk))
    return "\n".join(lines)


@tool
def read_function(name: str) -> str:
    """Read the full code of one function and keep it for the answer.
    Use a name from search_code, e.g. 'Ball:jump', 'Sprites.ballFrame' or 'ballGrid'."""
    found, note = find_chunks(name)
    if len(found) == 0:
        return "No function named '" + name + "'. Use search_code to find the right name."
    texts = []
    for chunk in found:
        texts.append(chunk["text"])
    return note + "\n\n".join(texts) + keep(found)


@tool
def read_file(path: str) -> str:
    """Read a whole small game file (at most 120 lines) and keep it for the answer,
    e.g. 'src/art/Palette.lua'. Use it for files of data or settings, not for big code files."""
    path = path.strip().replace("\\", "/")
    if path.startswith("game_project/"):
        path = path[len("game_project/"):]
    full = (CODE_DIR / path).resolve()
    if not full.is_relative_to(CODE_DIR.resolve()) or full.suffix != ".lua" or not full.exists():
        return "No game file '" + path + "'. Use search_code to find the right file."    # only game files

    lines = full.read_text(encoding="utf-8").splitlines()
    if len(lines) > MAX_READ_FILE_LINES:
        return (path + " has " + str(len(lines)) + " lines, too big to read whole. "
                "Use read_function on one of its functions: " + functions_in(path))
    chunk = {"text": path + " - whole file\n" + "\n".join(lines),       # same shape as an AST chunk
             "metadata": {"source": "code", "file": path, "start_line": 1, "end_line": len(lines),
                          "symbol": "", "kind": "file"}}
    return chunk["text"] + keep([chunk])


TOOLS = {"search_code": search_code, "read_function": read_function, "read_file": read_file}


def describe(call):
    """'read_function(ballGrid)' - one step, for the app and the terminal."""
    values = []
    for value in call["args"].values():
        values.append(str(value))
    return call["name"] + "(" + ", ".join(values) + ")"


def make_llm():
    """The agent's model with the 3 tools: Gemini (API) or a local model (Ollama)."""
    if AGENT_MODEL.startswith("gemini"):
        llm = ChatGoogleGenerativeAI(model=AGENT_MODEL, temperature=0, google_api_key=GEMINI_API_KEY,
                                     timeout=GEMINI_TIMEOUT, max_retries=GEMINI_MAX_RETRIES)
    else:
        llm = ChatOllama(model=AGENT_MODEL, temperature=0, reasoning=False, num_ctx=AGENT_CONTEXT)
    return llm.bind_tools([search_code, read_function, read_file])


def ask_model(llm, messages):
    """One agent round. Cached: the same conversation so far gives the saved reply (0 API calls).
    dumps/loads keep the whole reply, including the tool requests."""
    key_text = dumps(messages)
    saved = get_cached(AGENT_MODEL, key_text)
    if saved is not None:
        try:
            return loads(saved, allowed_objects="messages")   # only chat messages may be loaded back
        except Exception:
            pass                                         # unreadable cache entry: ask again
    reply = llm.invoke(messages)
    save_cached(AGENT_MODEL, key_text, dumps(reply))     # also counts the API call
    return reply


def explore(question):
    """Run the agent on one question. Returns (basket, steps): the chunks it kept and what it did."""
    BASKET.clear()
    llm = make_llm()
    messages = [SystemMessage(SYSTEM), HumanMessage("Question: " + question)]
    steps = []

    for round_number in range(MAX_AGENT_STEPS):
        reply = ask_model(llm, messages)                 # the model asks for tools (or stops)
        messages.append(reply)
        if not reply.tool_calls:
            break
        for call in reply.tool_calls:
            step = describe(call)
            if step in steps:
                result = "You already did exactly this. Try something else, or stop."
            elif call["name"] not in TOOLS:
                result = "There is no tool named " + call["name"] + "."
            else:
                try:
                    result = TOOLS[call["name"]].invoke(call["args"])     # OUR Python runs the tool
                except Exception as error:
                    result = "The tool failed: " + str(error)[:200]
            steps.append(step)
            call_id = call.get("id") or step                # some local models send no id
            messages.append(ToolMessage(content=result, tool_call_id=call_id))

    basket = []
    for chunk in BASKET:
        basket.append(chunk)
    return basket, steps


# ---- Try it: "python agent.py" ----
if __name__ == "__main__":
    for question in ["Make the ball colour orange.",
                     "How does the game choose which ball picture to draw?"]:
        print("\n" + "=" * 70 + "\n" + question + "\n" + "=" * 70)
        basket, steps = explore(question)
        number = 0
        for step in steps:
            number = number + 1
            print("  step", number, ":", step)
        print("  kept:")
        for chunk in basket:
            m = chunk["metadata"]
            print("     ", m["file"], str(m["start_line"]) + "-" + str(m["end_line"]), m["symbol"])
