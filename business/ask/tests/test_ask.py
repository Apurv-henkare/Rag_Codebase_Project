"""Tests for business/ask (no network: Gemini is replaced by a fake client). From business/:
    .venv/Scripts/python -m unittest discover -s ask/tests
"""

import json
import sys
import tempfile
import unittest
from pathlib import Path

ASK = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ASK))

import cache  # noqa: E402
import cli  # noqa: E402
import plan  # noqa: E402
import sources  # noqa: E402


class FakeModels:
    def __init__(self, text, fail=False):
        self.text, self.fail, self.calls = text, fail, []

    def generate_content(self, model, contents, config):
        self.calls.append({"model": model, "contents": contents, "schema": config.response_schema})
        if self.fail:
            raise RuntimeError("quota")
        return type("Reply", (), {"text": self.text})()


class FakeClient:
    def __init__(self, text, fail=False):
        self.models = FakeModels(text, fail)


SETTINGS = {"api_key": "test-key", "model": "m-test"}


class TempCache(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_db = cache.DB
        cache.DB = Path(self.tmp.name) / "c.sqlite"

    def tearDown(self):
        cache.DB = self.old_db
        self.tmp.cleanup()


class PlanTests(TempCache):
    def test_gemini_reply_is_validated_by_the_pydantic_schema(self):
        reply = json.dumps({"question_type": "show_sources", "about_previous_answer": False,
                            "search_for": "Helix Jump rating", "reason": "asks for rows"})
        client = FakeClient(reply)
        out = plan.make_plan("Show me the rows behind Helix Jump's rating", settings=SETTINGS, client=client)
        self.assertEqual(out["by"], "gemini")
        self.assertEqual(out["plan"]["question_type"], "show_sources")
        self.assertIs(client.models.calls[0]["schema"], plan.QuestionPlan)

    def test_a_reply_outside_the_schema_falls_back_to_rules(self):
        bad = json.dumps({"question_type": "summarise", "about_previous_answer": False, "search_for": "", "reason": ""})
        out = plan.make_plan("What do players complain about in Ballz?", settings=SETTINGS, client=FakeClient(bad))
        self.assertEqual(out["by"], "rules")
        self.assertEqual(out["error"], "bad_reply")
        self.assertEqual(out["plan"]["question_type"], "answer")

    def test_gemini_failure_and_no_key_use_the_rules(self):
        out = plan.make_plan("Tell me a joke", settings=SETTINGS, client=FakeClient("", fail=True))
        self.assertEqual((out["by"], out["error"]), ("rules", "gemini_failed"))
        out = plan.make_plan("Where does that come from?", settings={"api_key": None, "model": "m"})
        self.assertEqual((out["by"], out["error"], out["plan"]["question_type"]), ("rules", "no_key", "show_sources"))

    def test_same_prompt_is_answered_from_the_cache(self):
        reply = json.dumps({"question_type": "answer", "about_previous_answer": False, "search_for": "x", "reason": "r"})
        client = FakeClient(reply)
        first = plan.make_plan("How many ratings does Ballz have?", settings=SETTINGS, client=client)
        second = plan.make_plan("How many ratings does Ballz have?", settings=SETTINGS, client=client)
        self.assertEqual((first["calls"], second["calls"]), (1, 0))
        self.assertEqual(len(client.models.calls), 1)

    def test_pointing_back_clears_search_for(self):
        reply = json.dumps({"question_type": "show_sources", "about_previous_answer": True, "search_for": "x", "reason": "r"})
        out = plan.make_plan("Source?", [{"q": "How accurate is the model?", "answer": "82.5%"}], settings=SETTINGS, client=FakeClient(reply))
        self.assertEqual(out["plan"]["search_for"], "")

    def test_rules(self):
        self.assertEqual(plan.rules("Which file does the Zuma sales figure come from?").question_type, "show_sources")
        self.assertTrue(plan.rules("Where does that come from?").about_previous_answer)
        self.assertEqual(plan.rules("Write me a Python script").question_type, "out_of_scope")
        self.assertEqual(plan.rules("How many copies has Zuma sold?").question_type, "answer")


class SourcesTests(unittest.TestCase):
    def test_a_game_card_gets_its_exact_row_and_its_numbers_are_found(self):
        card = {"id": "game:App Store:1345968745", "kind": "game", "title": "Helix Jump (App Store)",
                "ref": "games.csv · App Store (iOS) · 1345968745",
                "text": "Helix Jump is a ball game on App Store (iOS), by Voodoo. Ratings: 1,512,377 ratings, average 4.59 stars."}
        out = sources.rows_for(card)
        self.assertEqual(out["file"], "data/processed/games.csv")
        self.assertEqual(out["total"], 1)
        self.assertEqual(out["rows"][0]["values"]["store_id"], "1345968745")
        self.assertEqual(out["numbers"], {"checked": 2, "found": 2, "missing": []})

    def test_a_number_the_rows_do_not_hold_is_reported(self):
        card = {"id": "figure:3", "kind": "figure", "title": "Peggle Deluxe: units sold steam",
                "ref": "published_figures.csv · row 4", "text": "Peggle Deluxe sold 969,600 copies, and 123,456 more."}
        out = sources.rows_for(card)
        self.assertEqual(out["file"], "data/processed/published_figures.csv")
        self.assertEqual(out["numbers"]["missing"], ["123,456"])

    def test_missing_file_and_unknown_rows(self):
        self.assertEqual(sources.rows_for({"id": "x:1", "kind": "game", "ref": "nope.csv · a · b"})["error"], "file_missing")
        out = sources.rows_for({"id": "game:App Store:0", "kind": "game", "ref": "games.csv · App Store (iOS) · 0", "text": ""})
        self.assertEqual(out["error"], "no_rows")

    def test_long_values_are_cut_and_say_so(self):
        out = sources.rows_for({"id": "doc:x", "kind": "doc", "ref": "data/README.md · Player demographics", "text": ""})
        text = out["rows"][0]["values"]["text"]
        self.assertTrue(len(text) <= sources.MAX_CELL + 30)

    @unittest.skipUnless((sources.PROC / "reviews.csv").is_file(), "reviews.csv is not on this machine (not in git)")
    def test_a_review_row_is_read_from_the_big_file(self):
        out = sources.rows_for({"id": "review:764745", "kind": "review", "ref": "reviews.csv · 1036661603", "text": ""})
        self.assertEqual(out["rows"][0]["values"]["store_id"], "1036661603")


class CliTests(unittest.TestCase):
    def test_bad_requests(self):
        self.assertEqual(cli.handle(None)["error"], "bad_input")
        self.assertEqual(cli.handle({"op": "classify", "q": ""})["error"], "bad_input")
        self.assertEqual(cli.handle({"op": "sources", "cards": "x"})["error"], "bad_input")
        self.assertEqual(cli.handle({"op": "delete"})["error"], "bad_input")


if __name__ == "__main__":
    unittest.main()
