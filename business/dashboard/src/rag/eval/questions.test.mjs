// Run with: node --test src/rag/eval/questions.test.mjs   (from dashboard/)
import test from "node:test";
import assert from "node:assert/strict";
import { QUESTIONS } from "./questions.mjs";
import { resolve } from "./run.mjs";

test("every expected card exists, and every in-scope question has an answering card", () => {
  for (const q of QUESTIONS) assert.doesNotThrow(() => resolve(q), q.id);
});

test("question ids are unique", () => {
  const ids = QUESTIONS.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("at least 100 questions, about a fifth out of scope", () => {
  assert.ok(QUESTIONS.length >= 100, `${QUESTIONS.length}`);
  const out = QUESTIONS.filter((q) => !q.answerable).length;
  assert.ok(out >= 15 && out <= 30, `${out} out of scope`);
});

test("every group is split between tune and holdout", () => {
  for (const group of new Set(QUESTIONS.map((q) => q.group))) {
    const splits = new Set(QUESTIONS.filter((q) => q.group === group).map((q) => q.split));
    assert.deepEqual([...splits].sort(), ["holdout", "tune"], group);
  }
});

test("a selector that matches nothing is an error, not a silent pass", () => {
  assert.throws(() => resolve({ id: "x", answerable: true, rel: [[2, "id", "game:nowhere"]] }), /no card matches/);
  assert.throws(() => resolve({ id: "x", answerable: true, rel: [[2, "review", /./]] }), /mark it "many"/);
  assert.throws(() => resolve({ id: "x", answerable: true, rel: [[1, "id", "theme:too many ads"]] }), /no card is graded 2/);
});
