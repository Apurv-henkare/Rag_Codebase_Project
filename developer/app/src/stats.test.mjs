import test from "node:test";
import assert from "node:assert/strict";
import { percentile, round2, sessionStats } from "./stats.js";

test("percentile matches app.py: ceil(p/100 * n) - 1 in the sorted list", () => {
  assert.equal(percentile([3, 1, 2], 95), 3);
  assert.equal(percentile([5], 95), 5);
  const twenty = Array.from({ length: 20 }, (_, i) => 20 - i);
  assert.equal(percentile(twenty, 95), 19);
  assert.equal(percentile(twenty, 50), 10);
});

test("session numbers: count, p95 and average", () => {
  assert.deepEqual(sessionStats([]), { answers: 0, p95: null, average: null });
  assert.deepEqual(sessionStats([1.234, 2.0, 4.111]), { answers: 3, p95: 4.11, average: 2.45 });
});

test("rounding to 2 places", () => {
  assert.equal(round2(1.005 + 0.001), 1.01);
  assert.equal(round2(0.4), 0.4);
});
