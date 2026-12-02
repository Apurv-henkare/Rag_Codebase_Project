const test = require("node:test");
const assert = require("node:assert/strict");
const { GENRES, coverSVG, wallItems } = require("../covers.js");

const REQUIRED = ["racing", "puzzle", "golf", "rpg", "space", "farming", "cards", "football", "rhythm",
  "strategy", "kart", "horror", "platformer", "fishing", "city", "fighting", "tennis", "logic"];

test("at least 18 genres with unique ids", () => {
  assert.ok(GENRES.length >= 18);
  assert.equal(new Set(GENRES.map((g) => g.id)).size, GENRES.length);
});

test("every required genre is drawn", () => {
  const ids = new Set(GENRES.map((g) => g.id));
  for (const id of REQUIRED) assert.ok(ids.has(id), `missing ${id}`);
});

test("every genre gives a complete svg with no text, in two variants", () => {
  for (const g of GENRES) {
    for (const v of [0, 1]) {
      const svg = coverSVG(g.id, v);
      assert.ok(svg.startsWith("<svg"), g.id);
      assert.ok(svg.includes('viewBox="0 0 120 160"'), g.id);
      assert.ok(!svg.includes("<text"), g.id);
      assert.ok(svg.endsWith("</svg>"), g.id);
    }
  }
});

test("variants differ in colour", () => {
  for (const g of GENRES) assert.notEqual(coverSVG(g.id, 0), coverSVG(g.id, 1), g.id);
});

test("wall of 40: every genre, no neighbours alike, same order every time", () => {
  const items = wallItems(40);
  assert.equal(items.length, 40);
  assert.ok(new Set(items.map((i) => i.genreId)).size >= 18);
  for (let i = 0; i < items.length - 1; i++) assert.notEqual(items[i].genreId, items[i + 1].genreId, `at ${i}`);
  assert.deepEqual(wallItems(40), items);
});

test("buildWall can repeat the set so the drifting wall loops without a seam", () => {
  const { buildWall } = require("../covers.js");
  const el = { innerHTML: "" };
  buildWall(el, 42, 2);
  const figs = el.innerHTML.match(/<figure class="cover">[\s\S]*?<\/figure>/g);
  assert.equal(figs.length, 84);
  assert.deepEqual(figs.slice(42), figs.slice(0, 42));
});
