"""Phase 8: run the new code from an answer inside a COPY of the game.

The real game_project/ is never changed:
  1. copy the game to a temporary folder
  2. swap the old function for the new one (or add it, if it is new) in the copy
  3. start the engine on the copy and wait until the window is closed, the game crashes,
     or the time limit is hit
  4. delete the copy
Try it: "python sandbox.py" (no API calls, two game windows open one after another).
"""

import shutil
import subprocess
import tempfile
import textwrap
from pathlib import Path
from config import CODE_DIR, LOVE_EXE, GAME_TIME_LIMIT
from code_check import get_lua_blocks, GAME, symbols
from load_code import get_function_name

# Put at the START of main.lua in the copy: on a crash, print the error and close the game
# (instead of the blue error screen), so Python can read the error.
CRASH_CATCHER = """-- added by sandbox.py
function love.errorhandler(msg)
    print("GAME ERROR: " .. tostring(msg))
    print(debug.traceback("", 2))
    io.stdout:flush()
end

"""


def is_function_start(line):
    """True for a top-level function line, e.g. 'function Ball:jump()'."""
    return line.startswith("function ") or line.startswith("local function ")


def function_end(lines, start):
    """Index of the 'end' line that closes the function starting at lines[start]."""
    if lines[start].rstrip().endswith(" end"):
        return start                                  # one-line function: function f() return 1 end
    i = start
    while i < len(lines) and lines[i].rstrip() != "end":
        i = i + 1
    return i


def split_functions(code):
    """The functions in one ```lua block: [(name, text), ...].
    Lines above a function (comments, new constants) stay with that function."""
    lines = textwrap.dedent(code).splitlines()
    functions = []
    above = []
    i = 0
    while i < len(lines):
        if is_function_start(lines[i]):
            end = function_end(lines, i)
            name = get_function_name(lines[i])
            text = "\n".join(above + lines[i:end + 1])
            functions.append((name, text))
            above = []
            i = end + 1
        else:
            if lines[i].strip() != "":
                above.append(lines[i])
            i = i + 1
    return functions


def find_file(name):
    """Which game file the function belongs in.
    'Ball:jump' -> its own file. A new 'Ball:shield' -> the file with Ball's other methods."""
    if name in GAME:
        return GAME[name].split(":")[0]
    for file_name, names in symbols["locals"].items():   # a local function, e.g. ballGrid in Sprites.lua
        if name in names:
            return file_name
    owner = name.replace(":", ".").split(".")[0]          # 'Ball:shield' -> 'Ball'
    for real in GAME:
        if real.startswith(owner + ":") or real.startswith(owner + "."):
            return GAME[real].split(":")[0]
    return "main.lua"                                    # a brand-new plain function


def find_function(lines, name):
    """(start, end) line indexes of a function in a file, or None if the file doesn't have it."""
    for i in range(len(lines)):
        if is_function_start(lines[i]) and get_function_name(lines[i]) == name:
            return i, function_end(lines, i)
    return None


def make_copy():
    """Copy the whole game to a new temporary folder and prepare it for a safe test run."""
    game_dir = Path(tempfile.mkdtemp(prefix="inflate_sandbox_")) / "game"
    shutil.copytree(CODE_DIR, game_dir, ignore=shutil.ignore_patterns(".git"))

    # own save folder, so a test run can't touch your real saved progress
    conf = game_dir / "conf.lua"
    text = conf.read_text(encoding="utf-8")
    text = text.replace("t.identity = 'inflate'", "t.identity = 'inflate_sandbox'")
    text = text.replace("t.window.title = 'Inflate'", "t.window.title = 'Inflate (sandbox test)'")
    conf.write_text(text, encoding="utf-8")

    main = game_dir / "main.lua"
    main.write_text(CRASH_CATCHER + main.read_text(encoding="utf-8"), encoding="utf-8")
    return game_dir


def patch_copy(game_dir, answer):
    """Put every function from the answer's ```lua blocks into the copy. Returns what changed."""
    changes = []
    for code in get_lua_blocks(answer):
        for name, text in split_functions(code):
            file_name = find_file(name)
            path = game_dir / file_name
            lines = path.read_text(encoding="utf-8").splitlines()
            found = find_function(lines, name)
            if found:
                start, end = found
                lines = lines[:start] + text.splitlines() + lines[end + 1:]
                changes.append("changed `" + name + "` in " + file_name
                               + " (old lines " + str(start + 1) + "-" + str(end + 1) + ")")
            else:
                lines = lines + [""] + text.splitlines()
                changes.append("added `" + name + "` at the end of " + file_name)
            path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return changes


def run_game(game_dir):
    """Start the engine on the copy and wait. Returns (status, output).
    status: 'ok' (window closed), 'crash' (error printed) or 'time_limit' (closed by us)."""
    no_console = getattr(subprocess, "CREATE_NO_WINDOW", 0)    # hide the extra black console window
    game = subprocess.Popen([str(LOVE_EXE), str(game_dir)],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace",
                            creationflags=no_console)
    try:
        output, _ = game.communicate(timeout=GAME_TIME_LIMIT)
    except subprocess.TimeoutExpired:
        game.kill()
        output, _ = game.communicate()
        return "time_limit", output

    if "GAME ERROR:" in output:
        return "crash", output[output.index("GAME ERROR:"):]
    if "Error: " in output:                           # an error before our catcher was ready
        return "crash", output[output.index("Error: "):]
    return "ok", output


def run_in_game(answer):
    """The whole sandbox for one answer. Returns a dict: status, message, changes, output."""
    game_dir = make_copy()
    changes = patch_copy(game_dir, answer)
    if not changes:
        shutil.rmtree(game_dir.parent, ignore_errors=True)
        return {"status": "nothing", "message": "No function found in the answer to run.",
                "changes": [], "output": ""}

    status, output = run_game(game_dir)
    shutil.rmtree(game_dir.parent, ignore_errors=True)     # throw the copy away

    if status == "ok":
        message = "The game ran with the new code and was closed normally."
    elif status == "crash":
        message = "The game crashed with the new code."
    else:
        message = ("The game was closed after " + str(GAME_TIME_LIMIT) + " s (time limit). "
                   "If the window froze, the new code may loop forever.")
    return {"status": status, "message": message, "changes": changes, "output": output.strip()}


# ---- Try it: "python sandbox.py" (no API calls) ----
if __name__ == "__main__":
    jump_higher = """```lua
function Ball:jump()
    local s = self:getSize()
    self.dy = -s.jumpSpeed * 1.5 * self.grav    -- 1.5x higher
    self.jumpBuffer = 0
    self.coyote = 0
    self.jumping = true
    self.jumpTime = 0
    self:playBounce(0.6)
    self:changeState('air')
end
```"""
    typo_crash = """```lua
function Ball:jump()
    local s = self:getSize()
    self.dy = -s.jumpSpeedd * self.grav         -- typo: jumpSpeedd does not exist -> nil
    self.jumping = true
    self:changeState('air')
end
```"""
    tests = [("jump 1.5x higher: start a level, jump, then close the window", jump_higher),
             ("typo: start a level and jump, the game should crash", typo_crash)]
    for title, answer in tests:
        print("\n" + title)
        result = run_in_game(answer)
        print("   status: ", result["status"])
        print("   message:", result["message"])
        print("   changes:", result["changes"])
        if result["status"] == "crash":
            print("   error:  ", result["output"][:300])
