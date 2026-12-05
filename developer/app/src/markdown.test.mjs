import test from "node:test";
import assert from "node:assert/strict";
import { parseBlocks, parseInline } from "./markdown.js";

test("a write_code answer: headings, text, a lua block and a list", () => {
  const answer = [
    "## How it works now",
    "The ball jumps in `Ball:jump` [1].",
    "It uses **jumpSpeed**.",
    "",
    "```lua",
    "function Ball:jump()",
    "    self.dy = -s.jumpSpeed * 1.5",
    "end",
    "```",
    "",
    "- first",
    "- second",
  ].join("\n");
  assert.deepEqual(parseBlocks(answer), [
    { type: "heading", level: 2, text: "How it works now" },
    { type: "paragraph", text: "The ball jumps in `Ball:jump` [1]. It uses **jumpSpeed**." },
    { type: "code", lang: "lua", text: "function Ball:jump()\n    self.dy = -s.jumpSpeed * 1.5\nend" },
    { type: "list", ordered: false, start: 1, items: [
      { depth: 0, text: "first", ordered: false, number: null },
      { depth: 0, text: "second", ordered: false, number: null },
    ] },
  ]);
});

test("code inside a fence is kept exactly, even lines that look like Markdown", () => {
  const blocks = parseBlocks("```\n# not a heading\n- not a list\n\n| a | b |\n```");
  assert.deepEqual(blocks, [{ type: "code", lang: "", text: "# not a heading\n- not a list\n\n| a | b |" }]);
});

test("an unclosed fence runs to the end instead of losing the code", () => {
  assert.deepEqual(parseBlocks("```lua\nlocal x = 1"), [{ type: "code", lang: "lua", text: "local x = 1" }]);
});

test("ordered and nested lists, wrapped items and blank lines between items", () => {
  const blocks = parseBlocks("3. one\n   still one\n\n4. two\n  - inside");
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].ordered, true);
  assert.equal(blocks[0].start, 3);
  assert.deepEqual(blocks[0].items.map((i) => [i.depth, i.text]), [[0, "one still one"], [0, "two"], [1, "inside"]]);
});

test("tables, quotes and rules", () => {
  const blocks = parseBlocks("| Name | Value |\n|---|:-:|\n| `GRAVITY` | 40 \\| 50 |\n\n> a note\n> more\n\n---");
  assert.deepEqual(blocks[0], { type: "table", header: ["Name", "Value"], rows: [["`GRAVITY`", "40 | 50"]] });
  assert.deepEqual(blocks[1], { type: "quote", blocks: [{ type: "paragraph", text: "a note more" }] });
  assert.deepEqual(blocks[2], { type: "rule" });
});

test("fixed replies and empty text", () => {
  assert.deepEqual(parseBlocks("I couldn't find that."), [{ type: "paragraph", text: "I couldn't find that." }]);
  assert.deepEqual(parseBlocks(""), []);
  assert.deepEqual(parseBlocks(undefined), []);
});

test("inline code, bold, italic and links", () => {
  assert.deepEqual(parseInline("See `love.graphics.draw` and **bold *both* here** [docs](https://love2d.org/wiki)."), [
    { type: "text", text: "See " },
    { type: "code", text: "love.graphics.draw" },
    { type: "text", text: " and " },
    { type: "strong", children: [{ type: "text", text: "bold " }, { type: "em", children: [{ type: "text", text: "both" }] }, { type: "text", text: " here" }] },
    { type: "text", text: " " },
    { type: "link", href: "https://love2d.org/wiki", children: [{ type: "text", text: "docs" }] },
    { type: "text", text: "." },
  ]);
});

test("stars in arithmetic, snake_case names and code spans are not turned into emphasis", () => {
  assert.deepEqual(parseInline("speed * 1.5 * grav"), [{ type: "text", text: "speed * 1.5 * grav" }]);
  assert.deepEqual(parseInline("move_x and COYOTE_TIME"), [{ type: "text", text: "move_x and COYOTE_TIME" }]);
  assert.deepEqual(parseInline("`a * b`"), [{ type: "code", text: "a * b" }]);
  assert.deepEqual(parseInline("``x ` y``"), [{ type: "code", text: "x ` y" }]);
});

test("only http(s) links become links: anything else stays text", () => {
  assert.deepEqual(parseInline("[x](javascript:alert(1))"), [{ type: "text", text: "[x](javascript:alert(1))" }]);
});
