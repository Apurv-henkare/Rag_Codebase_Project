// Inflate's own players, copied by hand from GameAnalytics screenshots (game 364183) on 2026-12-06.
// A snapshot, not live data. "approx" = read off a chart, so the number may be off by one or two.

export const inflateData = {
  source: "GameAnalytics, game 364183",
  snapshot: "6 Dec 2026",

  // the last 24 hours (6 Dec)
  last24h: { newUsers: 66, activeUsers: 67, returningUsers: 7 },

  // daily active users, 29 Nov - 5 Dec
  dau: [
    { label: "29 Nov", value: 0 },
    { label: "30 Nov", value: 6 },
    { label: "1 Dec", value: 3 },
    { label: "2 Dec", value: 5 },
    { label: "3 Dec", value: 1 },
    { label: "4 Dec", value: 1 },
    { label: "5 Dec", value: 1 },
  ],
  dauUnique: 11, // different players over those 7 days (the daily numbers add up to 17)

  // level attempts per day (approx)
  attempts: [
    { label: "29 Nov", value: 0 },
    { label: "30 Nov", value: 94 },
    { label: "1 Dec", value: 1 },
    { label: "2 Dec", value: 33 },
    { label: "3 Dec", value: 2 },
    { label: "4 Dec", value: 1 },
    { label: "5 Dec", value: 13 },
  ],
  attemptsTotal: 144,

  // level completes per level, 29 Nov - 5 Dec
  // level02 and level03 share one bar in the screenshot, so they stay together here
  completes: [
    { label: "01", value: 15 },
    { label: "02+03", value: 12 },
    { label: "04", value: 4 },
    { label: "05", value: 17 },
    { label: "06", value: 3 },
    { label: "07", value: 3 },
    { label: "08", value: 3 },
    { label: "09", value: 3 },
    { label: "10", value: 2 },
    { label: "11", value: 2 },
    { label: "12", value: 2 },
    { label: "13", value: 1 },
    { label: "14", value: 1 },
    { label: "15", value: 1 },
  ],
  completesTotal: 69,
};
