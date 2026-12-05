# Ask the data: the Python half

The question classifier and the source-row reader for Ask the data. The rest (search, the Gemini agent, the
checker and the page) is JavaScript in `../dashboard/src/rag/`. The agent's command (`agent/cli.mjs`) starts this
with `business/.venv`'s Python once per question and talks to it one JSON line at a time (`agent/pyhelper.js`).

| File | What it does |
|---|---|
| `plan.py` | `QuestionPlan`, a Pydantic model: `question_type` (`answer`, `show_sources` or `out_of_scope`), `about_previous_answer`, `search_for` and `reason`. Gemini fills it through structured output (`response_schema=QuestionPlan`, temperature 0) and Pydantic validates the reply. With no key, a failed call or a reply outside the schema, word rules decide instead, and the plan says `by: "rules"`. |
| `sources.py` | For a search card, the data file and the exact rows it was built from, read from disk now with every value as the file writes it. It then checks the card against those rows: each number the card states is looked for in them. `reviews.csv` (235 MB) is read through a small offset table kept in `.cache/`. |
| `cache.py` | A SQLite cache of Gemini replies (model + prompt), so the same question costs no call the second time. `ASK_NO_CACHE=1` turns it off. |
| `settings.py` | `GEMINI_API_KEY` and `GEMINI_MODEL` from the environment, the repo's `.env` or `business/.env` (the same order as `agent/gemini.js`). |
| `cli.py` | The JSON-lines command: `{"op": "classify", "q", "history"}` and `{"op": "sources", "cards"}`. |

What each question type does is in `../dashboard/README.md` ("Question types, hybrid search and sources").

```
.venv/Scripts/python -m pip install -r ask/requirements.txt
.venv/Scripts/python -m unittest discover -s ask/tests     # no network: Gemini is replaced by a fake
.venv/Scripts/python ask/cli.py                            # by hand: type {"op": "classify", "q": "Source?"}
```
