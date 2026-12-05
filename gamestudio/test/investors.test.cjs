const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "investors.html"), "utf8");
const js = fs.readFileSync(path.join(root, "investors", "investors.js"), "utf8");
const doc = JSON.parse(fs.readFileSync(path.join(root, "investors", "data", "games.json"), "utf8"));

test("two range sliders: cost from $6k to $10M, time from 8 months to 3 years", () => {
  assert.match(html, /id="cost-min"[^>]*/);
  assert.match(html, /id="cost-max"[^>]*/);
  assert.match(html, /id="time-min"[^>]*min="8" max="36"/);
  assert.match(html, /id="time-max"[^>]*min="8" max="36"/);
  assert.match(js, /COST_MIN = 6_000;/);
  assert.match(js, /COST_MAX = 10_000_000;/);
});

test("at least 30 games, each inside both ranges", () => {
  assert.ok(doc.games.length >= 30, `only ${doc.games.length} games`);
  for (const g of doc.games) {
    assert.ok(g.cost_usd >= 6_000 && g.cost_usd <= 10_000_000, `${g.title} cost ${g.cost_usd}`);
    assert.ok(g.dev_months >= 8 && g.dev_months <= 36, `${g.title} time ${g.dev_months}`);
  }
});

test("every game says where its numbers come from", () => {
  for (const g of doc.games) {
    assert.ok(g.cost_basis, `${g.title}: cost basis`);
    assert.ok(g.time_note, `${g.title}: time note`);
    assert.ok(["stated", "copies", "owners"].includes(g.revenue.basis), `${g.title}: revenue basis`);
    assert.ok(g.revenue.note, `${g.title}: revenue note`);
    assert.ok(g.sources.length >= 1 && g.sources.every((s) => /^https:\/\//.test(s.url)), `${g.title}: sources`);
    assert.ok(g.reviews.total > 0 && g.reviews.pct_positive >= 0 && g.reviews.pct_positive <= 100, `${g.title}: reviews`);
    assert.ok(g.genre && g.style, `${g.title}: genre`);
  }
});

test("no game appears twice", () => {
  const ids = doc.games.map((g) => g.appid);
  assert.equal(new Set(ids).size, ids.length);
});

test("player comments are never put on the page as HTML", () => {
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML/);
});
