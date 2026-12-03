// Run with: node --test src/rag/agent/   (from dashboard/)
import test from "node:test";
import assert from "node:assert/strict";
import { parseGame, rankGames, BY } from "./table.js";

const card = (id, text) => ({ id, kind: "game", title: id, text, entities: [] });
const HELIX = card("game:Google Play:helix", "Helix Jump is a ball game on Google Play (Android), by VOODOO. Category: Physics and bouncing. Released in 2018 (8.7 years on the market). Business model: free to download. Installs or owners: 401,482,257+ (installs (Google Play count)). Ratings: 4,138,125 ratings, average 3.86 stars, rating score 77.3 out of 100, 142,484 written reviews. Ratings per year on the market: 475,647. Revenue of Helix Jump: not published for this listing.");
const GD = card("game:App Store:gd", "Geometry Dash is a ball game on App Store (iOS), by RobTop Games AB. Category: Rhythm and hybrid. Released in 2013 (13.3 years on the market). Business model: price $3.99 on the collection day. Installs: not published (Apple publishes no install counts). Ratings: 279,434 ratings, average 4.57 stars, rating score 91.5 out of 100. Ratings per year on the market: 21,010.");
const ROCK = card("game:Steam:rock", "Rock of Ages is a ball game on Steam (PC), by ACE Team. Category: Boulder action. Released in 2011 (15.2 years on the market). Business model: price $1.99 on the collection day. Installs or owners: 200,000 to 500,000 (estimated owners (SteamSpy-style range)). Ratings: 3,784 ratings, rating score 91.8 out of 100. Ratings per year on the market: 249. Estimated revenue of Rock of Ages: $398,000 to $995,000 (owners × price on the collection day). Metacritic score: 74.");
const TINY = card("game:Google Play:tiny", "Bouncy Balls 3D! is a ball game on Google Play (Android), by TaleMonster Games. Category: Ball platformers. Released in 2026 (0.5 years on the market). Business model: free to download. Installs or owners: 669+ (installs (Google Play count)).");
const index = { chunks: [HELIX, GD, ROCK, TINY, { id: "theme:x", kind: "theme", title: "x", text: "Ratings: 9,999,999 ratings" }] };

test("reads the numbers a store-listing card writes", () => {
  assert.deepEqual(parseGame(HELIX), {
    store: "Google Play", developer: "VOODOO", category: "Physics and bouncing", year: 2018, free: true, price: 0,
    installs: 401482257, ratings: 4138125, stars: 3.86, score: 77.3, reviews: 142484, perYear: 475647,
    revenue: null, metacritic: null,
  });
  const rock = parseGame(ROCK);
  assert.equal(rock.installs, 200000, "a Steam owner range counts from its low end");
  assert.equal(rock.revenue, 398000);
  assert.equal(rock.metacritic, 74);
  assert.equal(rock.price, 1.99);
  assert.equal(parseGame(GD).installs, null, "the App Store publishes no installs");
  assert.equal(parseGame(TINY).ratings, null);
});

test("ranks games by a column, most first, skipping games without that number", () => {
  const r = rankGames(index, { by: "ratings" });
  assert.deepEqual(r.rows.map((x) => x.chunk.id), ["game:Google Play:helix", "game:App Store:gd", "game:Steam:rock"]);
  assert.equal(r.rows[0].shown, "4,138,125 ratings", "the value is written the way the card writes it");
  assert.equal(r.total, 3);
});

test("fewest first, filters, and a limit", () => {
  assert.equal(rankGames(index, { by: "rating_score", order: "asc" }).rows[0].chunk.id, "game:Google Play:helix");
  assert.deepEqual(rankGames(index, { by: "ratings", store: "App Store" }).rows.map((x) => x.chunk.id), ["game:App Store:gd"]);
  assert.deepEqual(rankGames(index, { by: "release_year", category: "boulder" }).rows.map((x) => x.chunk.id), ["game:Steam:rock"]);
  assert.deepEqual(rankGames(index, { by: "ratings", released_from: 2012, released_to: 2020 }).rows.map((x) => x.chunk.id), ["game:Google Play:helix", "game:App Store:gd"]);
  assert.deepEqual(rankGames(index, { by: "ratings", free: false }).rows.map((x) => x.chunk.id), ["game:App Store:gd", "game:Steam:rock"]);
  assert.equal(rankGames(index, { by: "ratings", min_ratings: 10000 }).total, 2);
  assert.equal(rankGames(index, { by: "ratings", limit: 1 }).rows.length, 1);
  assert.equal(rankGames(index, { by: "ratings", limit: 500 }).rows.length, 3, "limit is capped, never more than there are");
});

test("an unknown column or store is an error the model can read, not a crash", () => {
  assert.match(rankGames(index, { by: "vibes" }).error, /by must be one of/);
  assert.match(rankGames(index, { by: "ratings", store: "Xbox" }).error, /store must be/);
  assert.ok(BY.includes("estimated_revenue"));
});

test("says when a column mixes things that are not the same measure", () => {
  assert.match(rankGames(index, { by: "installs" }).note, /Google Play.*Steam/);
});
