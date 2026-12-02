const test = require("node:test");
const assert = require("node:assert/strict");
const { tilt, progress, panelState } = require("../main.js");

const rect = { left: 100, top: 100, width: 200, height: 100 };

test("tilt: centre is flat, edges tilt by the max, outside is clamped", () => {
  assert.deepEqual(tilt(200, 150, rect, 10), { rx: 0, ry: 0 });
  assert.deepEqual(tilt(300, 150, rect, 10), { rx: 0, ry: 10 });
  assert.deepEqual(tilt(100, 150, rect, 10), { rx: 0, ry: -10 });
  assert.deepEqual(tilt(200, 100, rect, 10), { rx: 10, ry: 0 });
  assert.deepEqual(tilt(900, 900, rect, 10), { rx: -10, ry: 10 });
});

test("progress runs 0 to 1 across the sticky section and clamps outside it", () => {
  assert.equal(progress(0, 1000, 3000, 1000), 0);
  assert.equal(progress(1000, 1000, 3000, 1000), 0);
  assert.equal(progress(2000, 1000, 3000, 1000), 0.5);
  assert.equal(progress(3000, 1000, 3000, 1000), 1);
  assert.equal(progress(9000, 1000, 3000, 1000), 1);
});

test("panelState: the current panel sits flat and fully visible, and holds briefly", () => {
  const now = panelState(0);
  assert.equal(now.opacity, 1);
  assert.equal(now.transform, "translate3d(0px, 0px, 0px) rotateX(0deg)");
  assert.deepEqual(panelState(0.1), now);
  assert.deepEqual(panelState(-0.1), now);
});

test("panelState: panels a full step away are hidden", () => {
  for (const d of [1, -1, 2.5, -3]) assert.equal(panelState(d).opacity, 0, String(d));
});

test("panelState: the next panel lies back and below, the last one tips up and away", () => {
  const next = panelState(-0.5).transform;
  const last = panelState(0.5).transform;
  assert.match(next, /translate3d\(0px, [1-9][\d.]*px, -[\d.]+px\) rotateX\([1-9][\d.]*deg\)/);
  assert.match(last, /translate3d\(0px, -[\d.]+px, -[\d.]+px\) rotateX\(-[\d.]+deg\)/);
  assert.ok(panelState(-0.5).opacity > 0 && panelState(-0.5).opacity < 1);
});

test("panelState: halfway between goals the two panels barely overlap", () => {
  assert.ok(panelState(0.5).opacity <= 0.2, `leaving ${panelState(0.5).opacity}`);
  assert.ok(panelState(-0.5).opacity <= 0.2, `arriving ${panelState(-0.5).opacity}`);
});
