const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { TILE, rng, heights, SCENES, pixelSize } = require("../assets/retro.js");

test("both scenes exist, each with layers that scroll at rising speeds", () => {
  for (const name of ["hills", "jungle"]) {
    const layers = SCENES[name];
    assert.ok(Array.isArray(layers) && layers.length >= 4, name);
    for (let i = 1; i < layers.length; i++) assert.ok(layers[i].speed > layers[i - 1].speed, `${name} layer ${i}`);
    for (const l of layers) assert.equal(typeof l.draw, "function");
  }
});

test("the same seed draws the same picture", () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

test("ground lines join up at the tile edge, so the repeat has no seam", () => {
  const hs = heights([[2, 40, 0.3], [5, 20, 1.1], [9, 9, 2]], 300);
  assert.equal(hs.length, TILE);
  const wrap = Math.abs(hs[TILE - 1] - hs[0]);
  const step = Math.max(...hs.slice(1).map((h, i) => Math.abs(h - hs[i])));
  assert.ok(wrap <= step, `wrap ${wrap} vs largest step ${step}`);
});

test("pixels get chunkier on wider screens", () => {
  assert.equal(pixelSize(375), 3);
  assert.equal(pixelSize(1024), 4);
  assert.equal(pixelSize(1920), 5);
});

test("the Investors page uses the jungle scene", () => {
  const inv = fs.readFileSync(path.join(__dirname, "..", "investors.html"), "utf8");
  assert.match(inv, /<body class="inv-page retro">/);
  assert.match(inv, /data-scene="jungle"/);
  assert.match(inv, /href="assets\/retro\.css"/);
  assert.match(inv, /src="assets\/retro\.js"/);
});

test("Projects keeps the original look", () => {
  const page = fs.readFileSync(path.join(__dirname, "..", "projects.html"), "utf8");
  assert.doesNotMatch(page, /retro/);
});
