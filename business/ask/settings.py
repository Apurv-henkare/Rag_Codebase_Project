"""GEMINI_API_KEY and GEMINI_MODEL: from the environment, else the repo's .env, else business/.env (as agent/gemini.js)."""

import os
import re
from pathlib import Path

BUSINESS = Path(__file__).resolve().parent.parent
ENV_FILES = [BUSINESS.parent / ".env", BUSINESS / ".env"]
DEFAULT_MODEL = "gemini-3.1-flash-lite"


def read_settings(env=None, files=ENV_FILES):
    env = os.environ if env is None else env
    found = {}
    for path in files:
        if not Path(path).is_file():
            continue
        for line in Path(path).read_text(encoding="utf-8").splitlines():
            m = re.match(r"^\s*(?:export\s+)?(GEMINI_API_KEY|GEMINI_MODEL)\s*=\s*(.*?)\s*$", line)
            if m and m.group(1) not in found:
                found[m.group(1)] = re.sub(r"^(['\"])(.*)\1$", r"\2", m.group(2))
    return {"api_key": env.get("GEMINI_API_KEY") or found.get("GEMINI_API_KEY") or None,
            "model": env.get("GEMINI_MODEL") or found.get("GEMINI_MODEL") or DEFAULT_MODEL}
