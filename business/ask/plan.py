"""Classify an Ask-the-data question with a Pydantic schema: answer it, or show where its data comes from.

Gemini fills QuestionPlan through structured output (the same way developer/planner.py fills QueryPlan),
and Pydantic validates the reply. Without a key, or when Gemini fails, simple word rules decide instead,
and the plan says so (by = "rules").
"""

import json
import re
from typing import Literal

from pydantic import BaseModel, Field, ValidationError

from cache import cached_call
from settings import read_settings

QuestionType = Literal["answer", "show_sources", "out_of_scope"]


class QuestionPlan(BaseModel):
    question_type: QuestionType = Field(description=(
        "answer: the user wants information from the data (facts, numbers, opinions, comparisons, rankings). "
        "show_sources: the user wants to SEE where data comes from: the file, the rows, the raw values, "
        "'show me the data behind', 'which file', 'where does this number come from'. "
        "out_of_scope: not about ball games, this project's data or how it was made (e.g. write code, weather, "
        "jokes, general knowledge)."))
    about_previous_answer: bool = Field(description=(
        "true only when the question points back at the previous answer ('where does that come from?', "
        "'show me the rows behind this', 'source?') instead of naming its own subject."))
    search_for: str = Field(description=(
        "What to look up in the data, in plain words, without the 'show me the source' part. "
        "Example: 'Show me the rows behind Helix Jump's rating' -> 'Helix Jump rating'. Empty if about_previous_answer."))
    reason: str = Field(description="One short sentence: why this type.")


PROMPT = """You sort questions for "Ask the data", a chat over one project's ball-game data:
store listings (Google Play, App Store, Steam), player reviews and review themes, country and language
activity, Google search interest, published sales and revenue figures, a catalogue of classic ball games,
model results, and notes on how the data was made.

Decide what the user wants. Fill every field.
{history}Question: {question}"""

SOURCE_WORDS = re.compile(
    r"\b(sources?|which (file|files|csv|table|dataset|rows?)|what (file|files|csv|table|rows?)|raw (data|rows?|values?)|"
    r"show (me )?(the )?(data|rows?|records?|table|file|csv|evidence)|data behind|rows? behind|comes? from|"
    r"where (does|do|did|is|are) .{0,60}(come|coming|from|stored|recorded)|where .{0,40} from\b|cite|citation|provenance)",
    re.I)
POINTS_BACK = re.compile(r"^(and )?(the |its |their )?(source|sources|rows?|data|evidence)\??$|\b(that|this|it|these|those|above|previous|last answer)\b", re.I)
OFF_TOPIC = re.compile(
    r"\b(write (me )?(a |some )?(code|poem|story|essay|song)|python|javascript|weather|recipe|joke|stock price|bitcoin|"
    r"capital of|president|prime minister|translate|homework)\b", re.I)


def rules(question):
    """The plan without Gemini: word rules. Used when there is no key or Gemini fails."""
    q = question.strip()
    if SOURCE_WORDS.search(q):
        back = bool(POINTS_BACK.search(q)) and len(q.split()) <= 12 and not re.search(r"[A-Z][a-z]+ [A-Z]", q[1:])
        return QuestionPlan(question_type="show_sources", about_previous_answer=back,
                            search_for="" if back else strip_source_words(q), reason="asks where data comes from")
    if OFF_TOPIC.search(q):
        return QuestionPlan(question_type="out_of_scope", about_previous_answer=False, search_for="",
                            reason="not about this data")
    return QuestionPlan(question_type="answer", about_previous_answer=False, search_for=q, reason="asks about the data")


def strip_source_words(q):
    q = re.sub(r"\b(show|me|the|data|rows?|records?|raw|values?|behind|source|sources|file|files|csv|table|which|what|"
               r"where|does|do|did|is|are|comes?|coming|from|for|of|please|can|you|i|see|evidence)\b", " ", q, flags=re.I)
    return re.sub(r"[?\s]+", " ", q).strip(" '’s")


def history_text(history):
    turns = [t for t in (history or []) if isinstance(t, dict) and isinstance(t.get("q"), str)][-2:]
    if not turns:
        return ""
    lines = [f"Q: {t['q'][:400]}\nA: {str(t.get('answer') or '(no answer)')[:600]}" for t in turns]
    return "Earlier in this conversation:\n" + "\n".join(lines) + "\n\n"


def make_plan(question, history=None, *, settings=None, client=None):
    """{"plan": QuestionPlan as a dict, "by": "gemini" | "rules", "calls": API calls made, "error"?: code}."""
    settings = settings or read_settings()
    if not settings["api_key"]:
        return {"plan": rules(question).model_dump(), "by": "rules", "calls": 0, "error": "no_key"}
    prompt = PROMPT.format(history=history_text(history), question=question.strip()[:400])
    try:
        text, calls = cached_call(settings["model"], prompt, lambda: ask_gemini(prompt, settings, client))
        plan = QuestionPlan.model_validate(json.loads(text))
    except (ValidationError, ValueError) as e:
        return {"plan": rules(question).model_dump(), "by": "rules", "calls": 1, "error": "bad_reply", "detail": str(e)[:200]}
    except Exception as e:  # network, quota, bad key: the rules still give a plan
        return {"plan": rules(question).model_dump(), "by": "rules", "calls": 1, "error": "gemini_failed", "detail": str(e)[:200]}
    if plan.about_previous_answer:
        plan.search_for = ""
    elif not plan.search_for.strip():
        plan.search_for = question.strip()
    return {"plan": plan.model_dump(), "by": "gemini", "calls": calls}


def ask_gemini(prompt, settings, client=None):
    """The JSON text of a QuestionPlan, from Gemini's structured output."""
    from google import genai
    from google.genai import types

    client = client or genai.Client(api_key=settings["api_key"])
    reply = client.models.generate_content(
        model=settings["model"], contents=prompt,
        config=types.GenerateContentConfig(response_mime_type="application/json", response_schema=QuestionPlan,
                                           temperature=0))
    return reply.text
