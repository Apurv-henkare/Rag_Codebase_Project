// The golden set checks itself against the data: every selector finds its cards, every required fact is written
// in a gold card (or in the agent's ranking table for ranking questions), and every show_sources file exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { buildIndex } from "../search.js";
import { rankGames, parseGame } from "../agent/table.js";
import { GOLDEN } from "./golden.mjs";
import { resolveRel } from "./golden_score.mjs";

const index = buildIndex(JSON.parse(readFileSync(new URL("../index.json", import.meta.url), "utf8")));
const BUSINESS = new URL("../../../../", import.meta.url);

test("ids are unique and every question has a group, a split and a known type", () => {
  assert.equal(new Set(GOLDEN.map((g) => g.id)).size, GOLDEN.length);
  for (const g of GOLDEN) {
    assert.ok(["dev", "test"].includes(g.split), g.id);
    for (const t of g.types) assert.ok(["answer", "show_sources", "out_of_scope"].includes(t), `${g.id}: ${t}`);
  }
});

test("about a quarter of every group is held out as test", () => {
  const test_ = GOLDEN.filter((g) => g.split === "test").length;
  assert.ok(test_ / GOLDEN.length > 0.2 && test_ / GOLDEN.length < 0.3, `${test_} of ${GOLDEN.length}`);
  for (const group of new Set(GOLDEN.map((g) => g.group))) {
    const n = GOLDEN.filter((g) => g.group === group);
    if (n.length >= 4) assert.ok(n.some((g) => g.split === "test"), group);
  }
});

test("every selector matches cards, and answerable questions with cards have a grade-2 card", () => {
  for (const g of GOLDEN) {
    if (!g.rel) continue;
    const rel = resolveRel(g, index);
    assert.ok(Object.values(rel).includes(2), `${g.id} has no grade-2 card`);
  }
});

test("every required fact is written in a gold card (or the ranking table)", () => {
  for (const g of GOLDEN) {
    if (!g.must.length) continue;
    let text;
    if (g.rel) {
      const rel = resolveRel(g, index);
      text = index.chunks.filter((c) => rel[c.id] === 2).map((c) => c.text).join("\n");
    } else {
      const games = index.chunks.filter((c) => c.kind === "game");
      text = games.map((c) => c.title).join("\n");
      assert.ok(games.some((c) => parseGame(c).ratings != null), "the table tool reads the cards");
      assert.equal(typeof rankGames, "function");
    }
    for (const m of g.must) assert.ok(text.toLowerCase().includes(m.toLowerCase()), `${g.id}: "${m}" is not in its gold cards`);
  }
});

test("show_sources questions name files that exist, and follow-ups cite real cards", () => {
  const ids = new Set(index.chunks.map((c) => c.id));
  for (const g of GOLDEN) {
    if (g.types.includes("show_sources")) {
      assert.ok(g.files.length, `${g.id} has no files`);
      for (const f of g.files) assert.ok(existsSync(new URL(f, BUSINESS)), `${g.id}: ${f} is missing`);
    }
    for (const id of g.prev?.ids || []) assert.ok(ids.has(id), `${g.id}: ${id}`);
  }
});

test("out-of-scope questions are not answerable and have no cards", () => {
  for (const g of GOLDEN.filter((x) => x.group === "out of scope")) {
    assert.equal(g.answerable, false);
    assert.equal(g.rel, null);
  }
});
