// The agent's table tool: rank store listings by a number their cards write, for "which / most / top N" questions
// that a 12-passage search cannot answer. Every value is read from a card's own text, so an answer that cites the
// card passes the same checks as any other.

const num = (s) => (s == null ? null : Number(String(s).replace(/,/g, "")));

/** The numbers and facts a store-listing card writes (null where it writes none). */
export function parseGame(chunk) {
  const t = chunk.text;
  const m = (re) => t.match(re);
  const steamRange = m(/Installs or owners: ([\d,]+) to [\d,]+/);
  const playCount = m(/Installs or owners: ([\d,]+)\+/);
  const price = m(/Business model: price \$([\d.]+)/);
  return {
    store: m(/ on (Google Play|App Store|Steam) \(/)?.[1] ?? null,
    developer: m(/\), by (.+?)\. Category:/)?.[1] ?? null,
    category: m(/Category: ([^.]+)\./)?.[1] ?? null,
    year: num(m(/Released in (\d{4})/)?.[1]),
    free: /Business model: free to download/.test(t) ? true : price ? false : null,
    price: price ? Number(price[1]) : /Business model: free to download/.test(t) ? 0 : null,
    installs: num((playCount || steamRange)?.[1]),
    ratings: num(m(/Ratings: ([\d,]+) ratings/)?.[1]),
    stars: num(m(/average ([\d.]+) stars/)?.[1]),
    score: num(m(/rating score ([\d.]+) out of 100/)?.[1]),
    reviews: num(m(/([\d,]+) written reviews/)?.[1]),
    perYear: num(m(/Ratings per year on the market: ([\d,]+)/)?.[1]),
    revenue: num(m(/Estimated revenue of .*?: \$([\d,]+) to/)?.[1]),
    metacritic: num(m(/Metacritic score: (\d+)/)?.[1]),
  };
}

// column -> [field, how the card writes it]
const COLUMNS = {
  ratings: ["ratings", (g, t) => t.match(/[\d,]+ ratings/)[0]],
  average_stars: ["stars", (g) => `average ${g.stars} stars`],
  rating_score: ["score", (g) => `rating score ${g.score} out of 100`],
  written_reviews: ["reviews", (g, t) => t.match(/[\d,]+ written reviews/)[0]],
  ratings_per_year: ["perYear", (g, t) => `${t.match(/Ratings per year on the market: ([\d,]+)/)[1]} ratings per year`],
  installs: ["installs", (g, t) => t.match(/Installs or owners: ([^(]+?) \(/)[1]],
  estimated_revenue: ["revenue", (g, t) => t.match(/Estimated revenue of .*?: (\$[\d,]+ to \$[\d,]+)/)[1]],
  price: ["price", (g) => (g.free ? "free to download" : `$${g.price}`)],
  release_year: ["year", (g) => `released in ${g.year}`],
  metacritic: ["metacritic", (g) => `Metacritic score ${g.metacritic}`],
};
export const BY = Object.keys(COLUMNS);
export const STORES = ["Google Play", "App Store", "Steam"];
const MAX_ROWS = 15;

const cache = new WeakMap();
function games(index) {
  if (!cache.has(index)) cache.set(index, index.chunks.filter((c) => c.kind === "game").map((chunk) => ({ chunk, g: parseGame(chunk) })));
  return cache.get(index);
}

/**
 * @param {{by: string, order?: "desc"|"asc", store?: string, category?: string, released_from?: number,
 *          released_to?: number, free?: boolean, min_ratings?: number, limit?: number}} args
 * @returns {{rows: {chunk, value: number, shown: string}[], total: number, note?: string} | {error: string}}
 */
export function rankGames(index, args = {}) {
  const { by, order = "desc", store, category, released_from, released_to, free, min_ratings } = args;
  if (!COLUMNS[by]) return { error: `by must be one of: ${BY.join(", ")}` };
  if (store && !STORES.includes(store)) return { error: `store must be one of: ${STORES.join(", ")}` };
  const [field, show] = COLUMNS[by];
  const cat = category ? String(category).toLowerCase() : null;
  const list = games(index).filter(({ g }) =>
    g[field] != null &&
    (!store || g.store === store) &&
    (!cat || (g.category || "").toLowerCase().includes(cat)) &&
    (released_from == null || (g.year != null && g.year >= released_from)) &&
    (released_to == null || (g.year != null && g.year <= released_to)) &&
    (free == null || g.free === free) &&
    (min_ratings == null || (g.ratings ?? 0) >= min_ratings));
  list.sort((a, b) => (order === "asc" ? a.g[field] - b.g[field] : b.g[field] - a.g[field]));
  const limit = Math.max(1, Math.min(MAX_ROWS, Number(args.limit) || 10));
  const rows = list.slice(0, limit).map(({ chunk, g }) => ({ chunk, value: g[field], shown: show(g, chunk.text) }));
  const out = { rows, total: list.length };
  if (by === "installs" && new Set(list.map((x) => x.g.store)).size > 1)
    out.note = "Google Play counts installs; Steam gives an owner range (ranked by its low end); the App Store publishes none.";
  if (by === "estimated_revenue") out.note = "Estimated revenue is only written for Steam listings (owners × price on the collection day).";
  return out;
}
