# GameStudio landing page — short design

Date: 2026-12-03 · Status: approved, built

## Intent

GameStudio is a studio that makes games in many genres, and it is using data from many games so investors can decide on the next one. This page is the front door. It must read as a game company at a glance, one that is not tied to a single genre. From it, visitors go to one of two places: Investors or Projects.

## Goals

- One landing page named GameStudio that clearly belongs to a game studio working across many genres.
- Two links: **Investors** → `investors.html`, **Projects** → `projects.html`.
- A designed look, using the reference (`Modern Gaming Platform Dashboard.png`) as a starting point but without its slop.

## Non-goals

- The Investor and Project pages. Only the links are built now, so clicking one shows "page not found" until those pages exist.
- Passwords, team login, data, charts, search, store features.

## Anti-goals (a failure even if it works)

- Looks like it makes one genre, for example all fantasy or all ball games.
- Looks like a player-facing game store (play buttons, ratings, carousels, upsell boxes).
- Purple gradients, glows, uppercase badges, rainbow tiles, made-up game titles, ratings or counts.

## Constraints

- The `business/` folder is not touched in any way.
- No image generator is connected, so all art is drawn in code.
- No numbers or claims on the page that the user has not confirmed. "Hundreds of games" stays off the page unless the user gives a real figure.

## Approaches

Background picture (the user picked the first):

1. **Wall of covers (picked).** About 40 small game covers, each a flat scene from a different genre, tilted and fading into the dark. Reads as "many games" at once, and it is the option that looks best drawn in code.
2. Shelf of game boxes. Calmer, but the spines are mostly text, so the variety comes across weakly.
3. Overworld map with an island per genre. Charming, but hard to draw well in code, and it can turn into a busy collage.

How it is built (my call): plain HTML, CSS and SVG with a little JavaScript, no build step or dependencies. React would add setup that one static page does not need.

## Design

**Direction**
- Product: a studio making games in many genres. Its front page sends investors and studio teams to their own part of the site.
- Character: confident, playful, wide-ranging.
- World: a wall of game covers in a dark room, lit by their own screens.
- Bright element: the cover wall, the only colourful thing on the page.
- Signature detail: arcade "1P / 2P" select. The links carry keycaps **1** and **2**, and pressing those keys opens them.

**Layout.** The first screen is full height. A quiet top bar holds the GameStudio wordmark and the text links Investors and Projects. Left side: headline (proposed: "One studio, every kind of game"), one line of subtext, and the two select tiles stacked:

- `1` **Investors** — See what a budget can build
- `2` **Projects** — The games we are making

Right side, taking at least half the width: the cover wall, slightly tilted in perspective, fading into the page on its left and bottom edges so the text sits on calm dark space. On small screens the wall sits behind the text, dimmed, and the tiles go full width.

**Covers.** Each cover is a simple flat SVG scene with its own small palette and a quiet genre tag in mono. Genres include racing, puzzle, golf, fantasy RPG, space shooter, farming, card game, football, rhythm, hex strategy, kart, horror, platformer, fishing, city builder, fighting, tennis and sudoku-style logic. There are about 16 to 20 distinct drawings, repeated with varied colours and order to fill about 40 tiles. No game titles.

**Look.** Ink-tinted near-black page (#0b0d14 family), three text roles, a warm amber accent used only on the keycaps' focus or active state and keyboard focus rings. The colour lives in the covers. Fonts: Bricolage Grotesque (headline and interface) with JetBrains Mono (genre tags, keycaps), from Google Fonts with system fallbacks. Weights 400 to 500, sentence case, no exclamation marks.

**Motion.** One short fade and rise of the text on load. The wall is static. Hovering a tile changes its surface and moves the arrow by a few pixels. Everything respects reduced-motion settings.

**Files.** `gamestudio/index.html` (with its CSS and JS in the same folder). The links are relative, so the future pages go beside it.

## Left to the builder

- Exact cover drawings and their palettes, within the rules above.
- Final subtext wording, kept short and free of claims.
- Exact tilt angle and fade of the wall, checked by rendering the page.

## Revision 2 (2026-12-03, user feedback)

- The GameStudio name is plain text and no longer a link. The Investors and Projects links in the top bar are gone, so the 1 and 2 tiles are the only way in.
- 3D effects:
  - The cover wall drifts upward in a seamless loop and leans toward the mouse.
  - The tiles are slabs that tilt toward the pointer, with the number key lifted forward, and they sink when pressed.
  - In the vision section, a cube of six covers turns a quarter for each goal.
  - All of it stays still when reduced motion is on.
- Vision copy rewritten to face visitors, not the internal plan, after looking at Supercell, Riot, Rovio, Ubisoft and Voodoo. They lead with one player-first line, and investors get their own place. It is a middle ground between players and investors:
  - Vision: "Games players love, and investors believe in"
  - Goals: Players first; Reach every player; Built to keep growing; Partners, not just backers
- The vision and goals show one at a time as you scroll, each swinging up in 3D. With reduced motion, or without JavaScript, they show as a plain list.

## Revision 3 (2026-12-03, user feedback)

- Removed: the "Press 1 or 2 to choose" hint, the "Our vision" link and label, the goal numbers and the 01 / 05 counter.
- Added "How we think about games", four short paragraphs on the studio's thinking, each swinging up in 3D as it scrolls into view.
- Added "Pick your path" at the bottom of the page, with the Investors and Projects tiles side by side. They are kept in the hero too.
- Waiting on the user: the blob background reference. The ChatGPT link needs the user's login and could not be read.

## Revision 4 (2026-12-03, user feedback)

- The "How we think" lines were folded into the five statements beside the rotating cube, so each statement is now a full paragraph. The separate section is gone.
- The Investors and Projects tiles sit under the cube and stay in view while you scroll the vision. On a phone they show as a compact pair under the statement. The bottom section with the tiles is gone.
- The vision scroll is shorter: 55svh per statement, down from 70svh.

## Revision 5 (2026-12-03, user feedback)

- In the vision scene, the Investors and Projects tiles sit under the statements on the left, side by side at the bottom. They are no longer under the cube.
- The cube is bigger: 340px, or 260px on shorter screens and 160px on phones. Its shadow sits beneath it.

## Revision 6 (2026-12-03, user feedback)

- Background: the user's "Neon Gaming Waves and Icons" picture, saved as `gamestudio/assets/neon-waves.webp` (40 KB). It is fixed behind the whole page, so the content scrolls over it.
- The cover wall fades into the picture with a mask, not a dark overlay. The tiles and cards are slightly see-through so the picture shows at their edges.

## Revision 7 (2026-12-03, user feedback)

- Bigger GameStudio logo: wordmark at 26px with a 30px mark (22px and 26px on phones).
- The footer is removed.
- The first screen no longer has the Investors and Projects tiles. They live only in the vision section, under the statements. In their place are three short facts: Every genre, Built to last, Players and partners.

## Revision 8 (2026-12-03, user feedback)

- Logo bigger again: wordmark at 34px with a 40px mark (26px and 30px on phones).
- The Investors and Projects boxes take their colours from the background picture:
  - Investors runs from purple to indigo, with a violet edge.
  - Projects runs from indigo to electric blue, with a sky-blue edge.
  - Both keep the slab base, the tilt and the hover sheen.
