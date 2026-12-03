// Run with: node --test src/rag/eval/metrics.test.mjs   (from dashboard/)
import test from "node:test";
import assert from "node:assert/strict";
import { hitAt, reciprocalRank, ndcgAt, recallAt, summarize, answeredFrom } from "./metrics.mjs";

// ranked card ids, and graded expected cards (2 = answers the question, 1 = useful)
const ranked = ["a", "b", "c", "d", "e"];

test("hit@k looks for a card that answers the question (grade 2)", () => {
  const rel = { c: 2, a: 1 };
  assert.equal(hitAt(ranked, rel, 1), 0, "a is only useful");
  assert.equal(hitAt(ranked, rel, 3), 1);
  assert.equal(hitAt(ranked, { z: 2 }, 5), 0);
});

test("hit@k falls back to useful cards when no card is graded 2", () => {
  assert.equal(hitAt(ranked, { b: 1 }, 2), 1);
});

test("reciprocal rank of the first answering card", () => {
  assert.equal(reciprocalRank(ranked, { c: 2, a: 1 }), 1 / 3);
  assert.equal(reciprocalRank(ranked, { a: 2 }), 1);
  assert.equal(reciprocalRank(ranked, { z: 2 }), 0);
});

test("nDCG@k is 1 for the ideal order and lower otherwise", () => {
  assert.equal(ndcgAt(["x", "y", "z"], { x: 2, y: 1 }, 3), 1);
  const swapped = ndcgAt(["y", "x", "z"], { x: 2, y: 1 }, 3);
  const expected = (1 / Math.log2(2) + 3 / Math.log2(3)) / (3 / Math.log2(2) + 1 / Math.log2(3));
  assert.ok(Math.abs(swapped - expected) < 1e-12, `${swapped} vs ${expected}`);
  assert.equal(ndcgAt(ranked, { z: 2 }, 5), 0);
  assert.equal(ndcgAt(ranked, {}, 5), 0);
});

test("nDCG@k only counts the first k places", () => {
  assert.equal(ndcgAt(["n", "x"], { x: 2 }, 1), 0);
});

test("recall@k divides by the expected cards, or by k when there are more than k", () => {
  assert.equal(recallAt(ranked, { a: 2, e: 1, z: 1 }, 5), 2 / 3);
  const many = Object.fromEntries("abcdefghij".split("").map((c) => [c, 1]));
  assert.equal(recallAt(["a", "b", "c"], many, 3), 1);
});

test("summarize averages each score and rounds to 3 places", () => {
  const s = summarize([{ hit1: 1, mrr: 0.5 }, { hit1: 0, mrr: 0.25 }]);
  assert.deepEqual(s, { n: 2, hit1: 0.5, mrr: 0.375 });
  assert.deepEqual(summarize([]), { n: 0 });
});

test("answeredFrom: an answer was shown and one of its statements cites an answering card", () => {
  const ranked = ["a", "b", "c"]; // S1, S2, S3
  const answer = (label, ...sources) => ({ label, claims: sources.map((s) => ({ text: "x", sources: s })) });
  assert.equal(answeredFrom(answer("verified", ["S2"]), ranked, { b: 2 }), 1);
  assert.equal(answeredFrom(answer("partial", ["S1"], ["S3", "S2"]), ranked, { b: 2 }), 1);
  assert.equal(answeredFrom(answer("verified", ["S1"]), ranked, { b: 2, a: 1 }), 0, "a useful card is not enough");
  assert.equal(answeredFrom(answer("none"), ranked, { b: 2 }), 0);
  assert.equal(answeredFrom(answer("verified", ["S9"]), ranked, { b: 2 }), 0);
});
