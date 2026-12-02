# GameStudio Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One static GameStudio front page with a code-drawn wall of game covers across many genres and two select tiles linking to Investors and Projects.

**Architecture:** Plain HTML + CSS + classic (non-module) JS in `gamestudio/`, so the page opens by double-click from `file://`. `covers.js` draws each genre cover as an SVG string and fills the wall. `main.js` handles the 1/2 keyboard shortcuts. Both expose pure functions that Node's built-in test runner checks.

**Tech Stack:** HTML, CSS, SVG, vanilla JS. Node 24 `node:test` for tests. Headless Chrome for render checks. No dependencies.

**Spec:** `docs/superpowers/specs/2026-12-03-gamestudio-landing-design.md`

## Global Constraints

- Never read, write or run anything under `business/`.
- Links: Investors → `investors.html`, Projects → `projects.html` (relative, not built yet).
- No game titles, counts, ratings or claims on the page. Headline: "One studio, every kind of game". Tile lines: "See what a budget can build" and "The games we are making".
- Page background ink family `#0b0d14`. Text `#eef0f5` / `#a3a9b8` / `#7a8296`. Hairlines are the primary text colour at 8%. Amber accent only on keycap active and focus states and focus rings.
- Fonts: Bricolage Grotesque (400/500) and JetBrains Mono (400), from Google Fonts with system fallbacks.
- No purple gradients, glows, gradient text, uppercase tracked labels, emoji, exclamation marks, or looping motion. One easing curve `cubic-bezier(0.22, 1, 0.36, 1)`. Everything static under `prefers-reduced-motion: reduce`.
- Spacing on the 4px grid. Radius: keycaps 6, tiles 14, covers 10.

## Review Focus

1. Opened from `file://` by double-click: ES modules are blocked there, so scripts must be classic. Test: `index.html` contains no `type="module"`.
2. Ctrl+1 / Alt+1 / Cmd+1 (browser tab switching) must not navigate. Only a bare 1 or 2 does. Test in Task 2.
3. Holding a key (auto-repeat) or pressing while focus is in an editable field must not navigate. Test in Task 2.
4. A phone-width screen (390px): no sideways scroll, tiles full width, wall dimmed behind the text. Checked by render in Task 3.
5. No network (fonts fail): the page still reads with fallback fonts. Checked in Task 3 by the font stacks in CSS.

---

### Task 1: Cover drawings and wall

**Files:**
- Create: `gamestudio/covers.js`
- Test: `gamestudio/test/covers.test.cjs`

**Interfaces:**
- Produces (on `globalThis.GameStudioCovers`, and `module.exports` under Node):
  - `GENRES: Array<{ id: string, label: string, draw(p: Palette): string }>`. At least 18 entries. `draw` returns SVG inner markup for a `0 0 120 160` viewBox.
  - `Palette = { sky: string, ground: string, a: string, b: string, ink: string }`
  - `coverSVG(genreId: string, variant: number): string`. A complete `<svg viewBox="0 0 120 160" aria-hidden="true">…</svg>`. `variant` picks one of at least 2 palettes for that genre.
  - `wallItems(count: number): Array<{ genreId: string, variant: number }>`. A deterministic order with no two neighbours sharing a genre.
  - `buildWall(el: Element, count = 40): void`. Fills `el` with `<figure class="cover">` (SVG + `<figcaption>` holding the genre label).

- [ ] **Step 1: Write failing tests** in `covers.test.cjs` (`node:test`, `require('../covers.js')`):
  - `GENRES.length >= 18`, and ids are unique.
  - The required ids are present: `racing, puzzle, golf, rpg, space, farming, cards, football, rhythm, strategy, kart, horror, platformer, fishing, city, fighting, tennis, logic`.
  - For every genre and variants 0 and 1: `coverSVG` starts with `<svg`, contains `viewBox="0 0 120 160"`, and contains no `<text`.
  - `wallItems(40).length === 40`, it covers at least 18 distinct genres, `items[i].genreId !== items[i+1].genreId` for all i, and calling it twice gives the same result.
- [ ] **Step 2: Run** `node --test gamestudio/test/` and expect it to FAIL (module missing).
- [ ] **Step 3: Implement `covers.js`** as an IIFE with no DOM access at load time. Each `draw` is a flat scene: simple shapes, one horizon or ground, a subject that names the genre at a glance (car on a road, falling blocks, flag and green, castle on a hill, ship and stars, field rows, fanned cards, pitch lines and ball, note lanes, hex map, kart on a curve, house with one lit window, platforms and a coin, rod over water, skyline, two fighters, court and net, number grid). Palettes are muted but distinct per genre. No pure saturated neon, and no purple-to-blue gradients.
- [ ] **Step 4: Run** `node --test gamestudio/test/` and expect PASS.
- [ ] **Step 5: Commit** `feat(gamestudio): genre cover drawings and wall`.

### Task 2: Keyboard select shortcuts

**Files:**
- Create: `gamestudio/main.js`
- Test: `gamestudio/test/shortcuts.test.cjs`

**Interfaces:**
- Consumes: `GameStudioCovers.buildWall` (Task 1).
- Produces: `GameStudioMain.shortcutTarget(e: {key, ctrlKey, altKey, metaKey, shiftKey, repeat, target}): string | null`. Returns `"investors.html"` for `1` and `"projects.html"` for `2`. Returns null on any modifier, on `repeat`, when `target` is an input, textarea, select or `isContentEditable`, and for any other key.
- On `DOMContentLoaded`: `buildWall(document.querySelector('.wall'))`, then a `keydown` listener. When it gets a target, it adds class `is-pressed` to the tile whose `data-key` matches and then sets `location.href`.

- [ ] **Step 1: Write failing tests**: `1` → `investors.html`, `2` → `projects.html`, `3` → null, `ctrlKey`/`altKey`/`metaKey` + `1` → null, `repeat: true` → null, `target: {tagName:'INPUT'}` → null, `target: {isContentEditable:true}` → null.
- [ ] **Step 2: Run** `node --test gamestudio/test/` and expect FAIL.
- [ ] **Step 3: Implement `main.js`** as an IIFE exporting the same way as Task 1. Only the listener touches the DOM.
- [ ] **Step 4: Run** `node --test gamestudio/test/` and expect PASS.
- [ ] **Step 5: Commit** `feat(gamestudio): 1/2 keyboard select`.

### Task 3: Page, styles and render check

**Files:**
- Create: `gamestudio/index.html`, `gamestudio/styles.css`
- Test: add `gamestudio/test/page.test.cjs`

**Interfaces:**
- Consumes: `covers.js`, `main.js` via classic `<script defer>` tags.
- Markup contract: `<header class="bar">` (wordmark "GameStudio", text links Investors and Projects); `<main class="hero">` with `h1` "One studio, every kind of game", one subtext line, `<nav class="select">` holding two `<a class="tile" data-key="1" href="investors.html">` / `data-key="2" href="projects.html"` (keycap `<kbd>`, name, line, arrow); `<div class="wall" aria-hidden="true">`.

- [ ] **Step 1: Write failing tests** reading `index.html` as text: has `<title>GameStudio</title>`, both hrefs exactly once inside `.tile` anchors with the matching `data-key`, no `type="module"`, no `!` in visible text, and the scripts in the order `covers.js` then `main.js`.
- [ ] **Step 2: Run** and expect FAIL.
- [ ] **Step 3: Write `index.html` and `styles.css`.**
  - Desktop: the hero fills `100svh`, text column on the left (max 560px).
  - The wall is absolutely placed on the right ~62% of the width: a grid of covers (5–6 columns) with `transform: perspective(1400px) rotateY(-14deg) rotateX(6deg)`, masked by a left-to-right and bottom fade into `#0b0d14`.
  - Tiles: `#11141c` surface, a hairline, radius 14, padding 20. Hover moves to `#1a1e28` and nudges the arrow 4px. `.is-pressed` and `:focus-visible` turn the keycap amber.
  - At or below 820px the wall sits behind the text at 0.35 opacity and the tiles go full width.
  - Entrance: text fades and rises 8px over 400ms, with no animation under reduced motion.
- [ ] **Step 4: Run** `node --test gamestudio/test/` and expect PASS.
- [ ] **Step 5: Render check.** Run headless Chrome screenshots of `file:///D:/Rag_Codebase_Project/gamestudio/index.html` at 1440×900 and 390×844 into the scratchpad. Look at both against the unslop checklist: no sideways scroll, text on calm space, covers read as different genres. Fix anything off, with at most 3 render rounds in total.
- [ ] **Step 6: Commit** `feat(gamestudio): landing page`.
