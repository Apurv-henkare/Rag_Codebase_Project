import { test } from "node:test";
import assert from "node:assert/strict";
import { factsFound, typeOk, answerText, citesGold, sourcesScores, retrievalScores, mean } from "./golden_score.mjs";

test("facts are found ignoring case and spacing", () => {
  assert.deepEqual(factsFound("Helix Jump has 1,512,377  ratings by VOODOO.", ["1,512,377", "Voodoo"]), { found: 2, of: 2, all: 1, missing: [] });
  assert.deepEqual(factsFound("It has 1.5 million ratings.", ["1,512,377"]), { found: 0, of: 1, all: 0, missing: ["1,512,377"] });
  assert.equal(factsFound("anything", []).all, 1);
});

test("a type is right when it is one of the accepted ones", () => {
  const g = { types: ["out_of_scope", "answer"] };
  assert.equal(typeOk({ question_type: "answer" }, g), 1);
  assert.equal(typeOk({ question_type: "show_sources" }, g), 0);
  assert.equal(typeOk(null, g), 0);
});

test("an answer cites gold only through a kept statement", () => {
  const result = { label: "verified", claims: [{ text: "a", sources: ["S2"] }] };
  assert.equal(citesGold(result, ["x", "gold"], { gold: 2 }), 1);
  assert.equal(citesGold(result, ["gold", "x"], { gold: 2 }), 0);
  assert.equal(citesGold({ label: "none", claims: [] }, ["gold"], { gold: 2 }), 0);
  assert.equal(answerText({ claims: [{ text: "a" }], why: [{ text: "b" }] }), "a b");
});

test("show_sources: gold card, right file, rows read and numbers matched", () => {
  const sources = [
    { id: "other", file: "data/x.csv", rows: [{}] },
    { id: "gold", file: "data/processed/games.csv", rows: [{}], numbers: { checked: 4, found: 4 } },
  ];
  assert.deepEqual(sourcesScores(sources, { gold: 2 }, ["data/processed/games.csv"]),
    { shown: 1, gold_card: 1, gold_first: 0, right_file: 1, rows_read: 1, numbers_match: 1 });
  assert.deepEqual(sourcesScores([{ id: "gold", error: "file_missing" }], { gold: 2 }, ["a.csv"]),
    { shown: 1, gold_card: 1, gold_first: 1, right_file: 0, rows_read: 0, numbers_match: 0 });
  assert.equal(sourcesScores([], { gold: 2 }, []).shown, 0);
});

test("retrieval scores and means", () => {
  const s = retrievalScores(["a", "b", "gold"], { gold: 2 });
  assert.equal(s.hit1, 0);
  assert.equal(s.hit3, 1);
  assert.ok(Math.abs(s.mrr - 1 / 3) < 1e-9);
  assert.deepEqual(mean([{ a: 1, b: "x" }, { a: 0 }]), { n: 2, a: 0.5 });
});
