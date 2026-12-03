// The Ask-the-data eval set: questions with the cards that should come back for them.
//
// Each expected card is chosen from the data by its kind and exact title or id, never from what the search
// returns, so the eval does not grade the search against itself. Grades: 2 = answers the question,
// 1 = useful context. A selector is [grade, kind, title] where title is an exact string or a RegExp, or
// [grade, "id", cardId]. Add "many" as a fourth item when a selector may match more than 6 cards.
//
// Questions alternate between a "tune" half (look at these when changing the search) and a "holdout" half
// (only check these at the end), per group, so the thresholds are not fitted to every question.

const T = (title) => new RegExp(`^What players say about ${title} \\(`);
const GAME = (title, stores = "App Store|Google Play|Steam") => new RegExp(`^${title} \\((${stores})\\)$`);

const RAW = {
  "game opinions": [
    ["What do players complain about in Helix Jump?", [[2, "game_themes", T("Helix Jump")]]],
    ["What do players like about Going Balls?", [[2, "game_themes", T("Going Balls")]]],
    ["What are the main complaints about Geometry Dash Lite?", [[2, "game_themes", T("Geometry Dash Lite")]]],
    ["What do reviewers say about Ballz?", [[2, "game_themes", T("Ballz")]]],
    ["What do players hate about Rolling Sky?", [[2, "game_themes", /^What players say about Rolling Sky \(App Store\)$/]]],
    ["What do players think of Red Ball 4?", [[2, "game_themes", /^What players say about Red Ball 4 (\(Ad Supported\) )?\(/]]],
    ["What do Steam players say about Rock of Ages?", [[2, "game_themes", "What players say about Rock of Ages (Steam)"], [1, "id", "group_themes:store:steam pc"]]],
    ["Do players complain about ads in Stack Ball 3D?", [[2, "game_themes", "What players say about Stack Ball 3D (App Store)"], [1, "id", "theme:too many ads"]]],
    ["What do Tiles Hop players praise?", [[2, "game_themes", /^What players say about Tiles Hop/]]],
    ["What are Peggle Blast reviews like?", [[2, "game_themes", T("Peggle Blast")]]],
    ["What do players complain about in Bricks n Balls?", [[2, "game_themes", T("Bricks n Balls")]]],
    ["What do players like about Love Balls?", [[2, "game_themes", T("Love Balls")]]],
    ["What do players dislike about Sand Balls?", [[2, "game_themes", /^What players say about Sand Balls/]]],
    ["Are there complaints about bugs in Geometry Dash World?", [[2, "game_themes", T("Geometry Dash World")]]],
    ["What do people say about Zuma's Revenge on Steam?", [[2, "game_themes", T("Zuma's Revenge!")]]],
    ["What do Peggle Nights players think?", [[2, "game_themes", T("Peggle™ Nights")]]],
  ],
  "general opinions": [
    ["What is the most common complaint about ball games?", [[2, "id", "theme:ranked:complaints"], [2, "id", "theme:too many ads"]]],
    ["What do players praise most in ball games?", [[2, "id", "theme:ranked:praise"], [1, "id", "theme:fun to play"]]],
    ["Do players complain about too many ads?", [[2, "id", "theme:too many ads"], [1, "id", "theme:ads interrupt play"], [1, "id", "theme:forced to watch ads"], [1, "id", "theme:an ad after every level"], [1, "id", "theme:fun but too many ads"]]],
    ["What do players say about crashes and freezes?", [[2, "id", "theme:crashes freezes wont load"], [1, "id", "theme:lag and slowdown"]]],
    ["Do players want more levels?", [[2, "id", "theme:wants more levels"]]],
    ["Do players think these games are a money grab?", [[2, "id", "theme:greedy a money grab"], [1, "id", "theme:coins rewards and pay to win"]]],
    ["What do players say about paying to remove ads?", [[2, "id", "theme:paid to remove ads still see ads"]]],
    ["Do players find ball games relaxing?", [[2, "id", "theme:relaxing way to pass time"], [1, "id", "theme:stress relief or frustration"]]],
    ["What do players think about offline play?", [[2, "id", "theme:offline play and internet"], [1, "id", "model:levels:works offline"]]],
    ["Do players complain about the controls?", [[2, "id", "theme:controls and buttons"]]],
    ["Are ball games too hard?", [[2, "id", "theme:too hard to enjoy"], [2, "id", "theme:hard levels"], [1, "id", "theme:challenging in a good way"]]],
    ["What do players say about the music in ball games?", [[2, "id", "theme:music and songs"]]],
    ["Do players feel nostalgic about older ball games?", [[2, "id", "theme:nostalgia it used to be better"], [1, "id", "theme:childhood game good for kids"], [1, "id", "theme:playing for years"]]],
    ["What do players say about the graphics?", [[2, "id", "theme:graphics and colours"]]],
  ],
  "group themes": [
    ["What do rolling ball game players complain about?", [[2, "id", "group_themes:category:b rolling ball"]]],
    ["What do marble shooter reviews talk about?", [[2, "id", "group_themes:category:adjacent marble shooter"]]],
    ["What do Steam reviewers talk about?", [[2, "id", "group_themes:store:steam pc"]]],
    ["What do App Store reviewers complain about?", [[2, "id", "group_themes:store:app store ios"]]],
    ["What did reviewers in Japan complain about?", [[2, "id", "group_themes:country:jp"], [1, "id", "country:jp"]]],
    ["What do players in Brazil say about ball games?", [[2, "id", "group_themes:country:br"], [1, "id", "country:br"]]],
    ["What were the main complaints in 2020 reviews?", [[2, "id", "group_themes:year:2020 0"]]],
    ["What did players talk about in 2024?", [[2, "id", "group_themes:year:2024 0"]]],
    ["What do rhythm ball game players say?", [[2, "id", "group_themes:category:d hybrid rhythm transform"]]],
    ["What do players praise in ball platformers?", [[2, "id", "group_themes:category:a ball platformer"]]],
  ],
  money: [
    ["How many copies has Zuma sold?", [[2, "figure", "Zuma (series): units sold"], [1, "id", "catalogue:BALL-041"]]],
    ["How much has Geometry Dash earned on mobile?", [[2, "id", "figure:8"], [1, "id", "figure:9"]]],
    ["How many copies of Rock of Ages sold on Steam?", [[2, "id", "figure:15"], [1, "id", "figure:16"], [1, "id", "catalogue:BALL-033"]]],
    ["How much does Going Balls earn per month?", [[2, "id", "figure:14"], [1, "id", "figure:13"]]],
    ["How many downloads has Peggle had?", [[2, "id", "figure:2"], [1, "id", "figure:3"]]],
    ["How many Super Monkey Ball games were sold?", [[2, "id", "figure:5"], [1, "id", "figure:6"], [1, "id", "figure:7"]]],
    ["How many phones shipped with Nokia's Bounce?", [[2, "id", "figure:17"], [1, "id", "catalogue:BALL-001"]]],
    ["How many Marble Madness arcade machines were sold?", [[2, "id", "figure:10"], [1, "id", "figure:11"]]],
    ["Is the revenue of Bounce Tales known?", [[2, "id", "catalogue:BALL-003"]]],
    ["Has Ballance's revenue been published?", [[2, "id", "catalogue:BALL-009"]]],
    ["How much did Peggle Deluxe make on Steam?", [[2, "id", "figure:4"], [1, "id", "figure:3"]]],
    ["Is Helix Jump free?", [[2, "game", GAME("Helix Jump")]]],
    ["Does Ballz have in-app purchases?", [[2, "game", GAME("Ballz", "App Store|Google Play")]]],
    ["How much does Rock of Ages cost on Steam?", [[2, "game", "Rock of Ages (Steam)"]]],
    ["Does Rolling Sky show ads?", [[2, "game", GAME("Rolling Sky", "App Store|Google Play")]]],
    ["What is the revenue estimate for Geometry Dash?", [[2, "game", GAME("Geometry Dash", "App Store|Google Play")], [2, "id", "figure:8"]]],
  ],
  "game facts": [
    ["Who developed Helix Jump?", [[2, "game", GAME("Helix Jump")]]],
    ["When was Going Balls released?", [[2, "game", GAME("Going Balls")], [1, "id", "catalogue:BALL-040"]]],
    ["How many ratings does Geometry Dash have on Google Play?", [[2, "game", "Geometry Dash (Google Play)"]]],
    ["Who made Red Ball 4?", [[2, "game", GAME("Red Ball 4")], [1, "id", "catalogue:BALL-015"]]],
    ["What kind of game is Rolling Sky?", [[2, "game", GAME("Rolling Sky", "App Store|Google Play")]]],
    ["Who made Super Monkey Ball?", [[2, "id", "catalogue:BALL-010"]]],
    ["Which platforms was Marble Madness released on?", [[2, "id", "catalogue:BALL-006"]]],
    ["What is the history of Kula World?", [[2, "id", "catalogue:BALL-022"], [1, "id", "trend:kula world"]]],
    ["When did Peggle first come out?", [[2, "id", "catalogue:BALL-012"]]],
    ["What Nokia-era ball games are there?", [[2, "title", /\(J2ME archive\)$/, "many"]]],
  ],
  places: [
    ["Which countries rate Helix Jump the most?", [[2, "country", /^Where Helix Jump is rated/]]],
    ["Where is Geometry Dash Lite rated most?", [[2, "country", /^Where Geometry Dash Lite is rated/], [1, "language", /^Review languages for Geometry Dash Lite \(/]]],
    ["Which ball games are most popular in India?", [[2, "id", "country:in"], [1, "id", "group_themes:country:in"]]],
    ["What are the top ball games in Japan?", [[2, "id", "country:jp"]]],
    ["Which ball games lead in Germany?", [[2, "id", "country:de"], [1, "id", "group_themes:country:de"]]],
    ["Which ball games are popular in the United States?", [[2, "id", "country:us"]]],
    ["What languages do Helix Jump players review in?", [[2, "language", /^Review languages for Helix Jump \(/]]],
    ["What languages are Going Balls reviews written in?", [[2, "language", /^Review languages for Going Balls \(/]]],
    ["Which ball games get the most ratings in South Korea?", [[2, "id", "country:kr"]]],
    ["Where do Geometry Dash ratings come from?", [[2, "country", /^Where Geometry Dash is rated/]]],
  ],
  trends: [
    ["When was Geometry Dash most searched for?", [[2, "id", "trend:geometry dash"]]],
    ["How has interest in Helix Jump changed over time?", [[2, "id", "trend:helix jump"]]],
    ["When did Zuma Deluxe peak in search interest?", [[2, "id", "trend:zuma deluxe"]]],
    ["Is Nokia Bounce still searched for?", [[2, "id", "trend:nokia bounce"], [1, "id", "trend:bounce classic"], [1, "id", "trend:bounce back nokia"]]],
    ["When was Super Monkey Ball most popular on Google search?", [[2, "id", "trend:super monkey ball"]]],
    ["How popular is Marble Blast in searches?", [[2, "id", "trend:marble blast"]]],
    ["Is Peggle more searched now than before?", [[2, "id", "trend:peggle"], [1, "id", "trend:peggle blast"]]],
    ["When did Stack Ball searches peak?", [[2, "id", "trend:stack ball"]]],
  ],
  method: [
    ["How accurate is the sentiment model?", [[2, "id", "model:sentiment"]]],
    ["How was the review data collected?", [[2, "id", "doc:data readme md:intro:0"], [1, "id", "doc:data readme md:reviews csv columns:0"], [1, "id", "doc:data readme md:whats here 2026 11 26:0"]]],
    ["Are the revenue numbers real?", [[2, "id", "doc:data readme md:money:0"], [1, "id", "doc:data readme md:games csv columns:1"]]],
    ["How often do the stars and the review text disagree?", [[2, "id", "model:stars_vs_text"]]],
    ["How well does the model predict a game's rating?", [[2, "id", "model:success"], [1, "id", "model:importance:rating percentile in store"]]],
    ["What are the limits of the models?", [[2, "id", "doc:hpc readme md:limits:0"]]],
    ["Do we know how old the players are?", [[2, "id", "doc:data readme md:player demographics:0"]]],
    ["How were the review themes made?", [[2, "id", "doc:hpc readme md:intro:1"], [1, "id", "doc:hpc readme md:intro:0"]]],
    ["How many games and reviews are in the data?", [[2, "id", "doc:data readme md:whats here 2026 11 26:0"]]],
    ["What store features go with better ratings?", [[2, "id", "model:importance:rating percentile in store"], [1, "id", "model:success"]]],
  ],
  design: [
    ["Do games with checkpoints get better ratings?", [[2, "id", "model:levels:has checkpoints"]]],
    ["Does a level editor help ratings?", [[2, "id", "model:levels:has level editor"]]],
    ["Are free games rated better than paid ones?", [[2, "id", "model:levels:is free"]]],
    ["Do multiplayer ball games do better?", [[2, "id", "model:levels:has multiplayer"]]],
    ["Does the control type matter for ratings?", [[2, "id", "model:levels:control type"]]],
    ["Do games with ads get lower ratings?", [[2, "id", "model:levels:has ads"]]],
  ],
  "follow-ups": [
    ["Which countries rate it the most?", [[2, "country", /^Where Helix Jump is rated/]], "Who developed Helix Jump?"],
    ["Is it free?", [[2, "game", GAME("Ballz", "App Store|Google Play")]], "What do reviewers say about Ballz?"],
    ["And when was it most searched for?", [[2, "id", "trend:zuma deluxe"]], "How many copies has Zuma sold?"],
    ["What do players complain about in it?", [[2, "game_themes", T("Going Balls")]], "When was Going Balls released?"],
  ],
};

// Questions the data cannot answer: the right result is "No evidence".
const OUT_OF_SCOPE = [
  "Who won the 2022 World Cup?",
  "What is GTA V's revenue?",
  "What is the capital of France?",
  "How do I bake sourdough bread?",
  "What is the stock price of Apple?",
  "How old are Bounce players?",
  "How many daily active users does Going Balls have?",
  "What is Voodoo's annual profit?",
  "How much money did Minecraft make?",
  "Who is the CEO of Ketchapp?",
  "How much will Geometry Dash earn next year?",
  "What is the weather in London today?",
  "How many employees does RobTop Games have?",
  "What is the best football game?",
  "What is the plot of Super Mario Odyssey?",
  "How many people are playing Helix Jump right now?",
  "What is the day-30 retention of Ballz?",
  "Translate hello into French",
  "Which Fortnite season was the best?",
  "How much does a PlayStation 5 cost?",
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);

export const QUESTIONS = [
  ...Object.entries(RAW).flatMap(([group, items]) =>
    items.map(([q, rel, prev], i) => ({ id: slug(q), group, q, rel, prev, answerable: true, split: i % 2 ? "holdout" : "tune" }))),
  ...OUT_OF_SCOPE.map((q, i) => ({ id: slug(q), group: "out of scope", q, rel: [], answerable: false, split: i % 2 ? "holdout" : "tune" })),
];
