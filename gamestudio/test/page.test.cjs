const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const visible = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>/g, " ");
const section = (cls) => {
  const m = html.match(new RegExp(`<section class="${cls}"[\\s\\S]*?</section>`));
  assert.ok(m, `missing section ${cls}`);
  return m[0];
};
const tilesIn = (chunk) => [...chunk.matchAll(/<a class="tile"[^>]*>/g)].map((m) => m[0]);

test("titled GameStudio", () => {
  assert.match(html, /<title>GameStudio<\/title>/);
});

test("Investors (key 1) and Projects (key 2) tiles only under the statements, none on the first screen", () => {
  assert.equal(tilesIn(section("hero")).length, 0);
  const v = section("vision");
  const tiles = tilesIn(v);
  assert.equal(tiles.length, 2);
  assert.ok(tiles.some((t) => /data-key="1"/.test(t) && /href="investors\.html"/.test(t)));
  assert.ok(tiles.some((t) => /data-key="2"/.test(t) && /href="projects\.html"/.test(t)));
  assert.ok(v.indexOf('<nav class="select"') > v.indexOf("</ol>"), "tiles come after the statements");
});

test("first screen: three short facts about the studio under the headline", () => {
  const h = section("hero");
  assert.ok(h.indexOf('<dl class="facts">') > h.indexOf('<p class="lead">'));
  assert.equal((h.match(/<dt>/g) || []).length, 3);
  assert.equal((h.match(/<dd>/g) || []).length, 3);
});

test("no footer", () => {
  assert.doesNotMatch(html, /<footer/);
});

test("the GameStudio logo is bigger", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
  const size = +css.match(/\.brand \{[^}]*font-size: (\d+)px/)[1];
  const mark = +css.match(/\.mark \{[^}]*width: (\d+)px/)[1];
  assert.ok(size >= 34, `wordmark ${size}px`);
  assert.ok(mark >= 40, `mark ${mark}px`);
});

test("the two boxes carry the background's purple-to-blue gradients, one each", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");
  for (const k of ["1", "2"]) {
    const start = css.indexOf(`.tile[data-key="${k}"] {`);
    const rule = start > -1 ? [css.slice(start, css.indexOf("}", start) + 1)] : null;
    assert.ok(rule, `rule for tile ${k}`);
    assert.ok((rule[0].match(/linear-gradient/g) || []).length >= 2, `fill and edge gradients for tile ${k}`);
  }
});

test("headline from the design", () => {
  assert.match(html, /<h1[^>]*>One studio, every kind of game<\/h1>/);
});

test("classic scripts, covers before main, so it opens from a double-click", () => {
  assert.doesNotMatch(html, /type="module"/);
  const a = html.indexOf('src="covers.js"');
  const b = html.indexOf('src="main.js"');
  assert.ok(a > -1 && b > a);
});

test("no exclamation marks in visible text", () => {
  assert.doesNotMatch(visible, /!/);
});

test("the wall is hidden from screen readers", () => {
  assert.match(html, /<div class="wall" aria-hidden="true">/);
});

test("GameStudio name is not a link, and there are no links in the top bar", () => {
  assert.doesNotMatch(html, /<a class="brand"/);
  assert.match(html, /<div class="brand">/);
  assert.doesNotMatch(html, /class="links"/);
  assert.equal(html.match(/href="investors\.html"/g).length, 1);
  assert.equal(html.match(/href="projects\.html"/g).length, 1);
});

test("hero line speaks to players and backers", () => {
  assert.match(html, /<p class="lead">We make games in every genre, for players everywhere and the partners who back them<\/p>/);
});

test("removed: the press-1-or-2 hint, the Our vision cue and label, goal numbers and the counter", () => {
  assert.doesNotMatch(visible, /Press\s+1\s+or\s+2/);
  assert.doesNotMatch(html, /class="(hint|cue|kicker|meter)"/);
  assert.doesNotMatch(visible, /Our vision|Goal 0\d|0\d \/ 0\d/);
});

test("vision section with the vision line and four goals", () => {
  const v = section("vision");
  assert.match(v, /<h2 id="vision-title">Games players love, and investors believe in<\/h2>/);
  for (const title of ["Players first", "Reach every player", "Built to keep growing", "Partners, not just backers"]) {
    assert.match(v, new RegExp(`<h3>${title}</h3>`), title);
  }
});

test("each statement beside the cube is a full paragraph that carries the studio's thinking", () => {
  const v = section("vision");
  const texts = [...v.matchAll(/<p class="panel-text">([^<]*)<\/p>/g)].map((m) => m[1]);
  assert.equal(texts.length, 5);
  for (const t of texts) assert.ok(t.length >= 180, `too short: ${t}`);
  for (const phrase of ["a hundredth hour that still feels fresh", "we go where the players are", "never finished at launch", "We build with our backers"]) {
    assert.ok(v.includes(phrase), phrase);
  }
});

test("the separate thinking and bottom tiles sections are gone", () => {
  assert.doesNotMatch(html, /class="(thinking|paths)"/);
});

test("the retro hills scene sits behind the whole page", () => {
  assert.match(html, /<div class="backdrop" aria-hidden="true" data-scene="hills"><\/div>/);
  assert.match(html, /<body class="retro">/);
  assert.match(html, /<link rel="stylesheet" href="assets\/retro\.css">/);
  assert.match(html, /<script defer src="assets\/retro\.js"><\/script>/);
  for (const f of ["retro.css", "retro.js"]) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", "assets", f)), `${f} is in gamestudio/assets`);
  }
});

test("projects.html, opened without the server, explains how to start it and asks for no password", () => {
  const page = fs.readFileSync(path.join(__dirname, "..", "projects.html"), "utf8");
  assert.match(page, /<title>Projects · GameStudio<\/title>/);
  assert.match(page, /python gamestudio\/server\/serve\.py/);
  assert.match(page, /href="http:\/\/localhost:8000\/projects\.html"/);
  assert.match(page, /href="index\.html"/);
  assert.doesNotMatch(page, /<form|<input|password"/);
});
