// The golden test set for Ask the data (hybrid search, the Pydantic question classifier and show_sources).
// Written from the data (card titles and texts in index.json, and table.js rankings), never from what the search
// or the agent returns, so the system is not graded against itself. The older questions.mjs set stays as a
// regression check.
//
// Each question:
//   q          the question
//   type       the question type the classifier should give: "answer" | "show_sources" | "out_of_scope",
//              or a list when more than one is right (a question about a game the data lacks may be either)
//   rel        expected cards, as in questions.mjs: [grade, kind, exact title | RegExp] or [grade, "id", cardId];
//              grade 2 = answers the question, 1 = useful. null = no card answers it (refusals, rankings)
//   must       facts the answer must state, copied from the gold cards (or the ranking) exactly as they write them
//   answerable false when the right reply is a refusal
//   files      show_sources only: the data files the shown rows must come from
//   prev       a follow-up: the earlier question, and (for show_sources) the cards its answer cited
//
// Split: in every group, every 4th question is "test". The test half is run once, at the end, after every
// change is frozen; dev is for building. Nothing here is edited after seeing a system's output.

const T = (title) => new RegExp(`^What players say about ${title} \\(`);
const G = (title, stores = "App Store|Google Play|Steam") => new RegExp(`^${title} \\((${stores})\\)$`);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TH = (name) => [2, "id", `theme:${name}`];

const RAW = {
  "game facts": [
    { q: "Who is the developer of Rolling Sky on the App Store?", rel: [[2, "game", "Rolling Sky (App Store)"]], must: ["Forward Vision Corporation Limited"] },
    { q: "What is the average star rating of Geometry Dash on Google Play?", rel: [[2, "game", "Geometry Dash (Google Play)"]], must: ["4.76"] },
    { q: "How many ratings does Ballz have on the App Store?", rel: [[2, "game", "Ballz (App Store)"]], must: ["70,989"] },
    { q: "What year did Stack Ball 3D come out on the App Store?", rel: [[2, "game", "Stack Ball 3D (App Store)"]], must: ["2019"] },
    { q: "Is Tiles Hop free to download?", rel: [[2, "game", /^Tiles Hop(: Rhythm Music Ball \(App Store\)| Music & Ball Game \(Google Play\))$/]], must: ["free to download"] },
    { q: "How many installs does Going Balls have on Google Play?", rel: [[2, "game", "Going Balls (Google Play)"]], must: ["452,149,437"] },
    { q: "How much does Peggle Nights cost on Steam?", rel: [[2, "game", "Peggle™ Nights (Steam)"]], must: ["$0.99"] },
    { q: "Who makes Love Balls?", rel: [[2, "game", "Love Balls (Google Play)"]], must: ["Lion Studios"] },
    { q: "How many ratings does Helix Jump have on Google Play?", rel: [[2, "game", "Helix Jump (Google Play)"]], must: ["4,138,125"] },
    { q: "When was Rock of Ages 2 released?", rel: [[2, "game", "Rock of Ages 2: Bigger & Boulder™ (Steam)"], [1, "id", "catalogue:BALL-034"]], must: ["2017"] },
    { q: "What is the rating score of Bricks n Balls on Google Play?", rel: [[2, "game", "Bricks n Balls (Google Play)"]], must: ["85.3"] },
    { q: "Which company made Color Bump 3D?", rel: [[2, "game", "Color Bump 3D: ASMR ball game (Google Play)"]], must: ["CASUAL AZUR GAMES"] },
    { q: "How many ratings per year does Helix Jump get on the App Store?", rel: [[2, "game", "Helix Jump (App Store)"]], must: ["171,861"] },
    { q: "What are the controls in Rolling Sky on the App Store?", rel: [[2, "game", "Rolling Sky (App Store)"]], must: ["swipe/drag"] },
    { q: "What is the average rating of Geometry Dash World on the App Store?", rel: [[2, "game", "Geometry Dash World (App Store)"]], must: ["4.49"] },
    { q: "Who developed Pokey Ball?", rel: [[2, "game", "Pokey Ball (App Store)"]], must: ["Voodoo"] },
  ],
  "game opinions": [
    { q: "What do Geometry Dash Meltdown players complain about?", rel: [[2, "game_themes", T("Geometry Dash Meltdown")]] },
    { q: "What do players like most about Roller Splat!?", rel: [[2, "game_themes", T(esc("Roller Splat!"))]] },
    { q: "What do people dislike about Fire Balls 3D?", rel: [[2, "game_themes", T("Fire Balls 3D")]] },
    { q: "What are the biggest complaints about Marble Master?", rel: [[2, "game_themes", T("Marble Master")]] },
    { q: "What do Pokey Ball reviewers praise?", rel: [[2, "game_themes", T("Pokey Ball")]] },
    { q: "What do players say about Bouncemasters?", rel: [[2, "game_themes", /^What players say about Bouncemasters/]] },
    { q: "What do Rock of Ages 2 players say on Steam?", rel: [[2, "game_themes", /^What players say about Rock of Ages 2/]] },
    { q: "Do players complain about ads in Color Bump 3D?", rel: [[2, "game_themes", /^What players say about Color Bump 3D/], [1, "id", "theme:too many ads"]] },
    { q: "What do players think of Physics Balls?", rel: [[2, "game_themes", /^What players say about Physics Balls( Pro)? \(/]] },
    { q: "What do reviewers criticise in Jungle Marble Blast?", rel: [[2, "game_themes", /^What players say about Jungle Marble Blast( 2)? \(/]] },
    { q: "What do players praise in Magnet Balls?", rel: [[2, "game_themes", /^What players say about Magnet Balls/]] },
    { q: "What do Peggle Nights players think?", rel: [[2, "game_themes", /^What players say about Peggle™ Nights/]] },
    { q: "What do people complain about in Bounce Classic?", rel: [[2, "game_themes", T("Bounce Classic")]] },
    { q: "What do players say about Going Balls on the App Store?", rel: [[2, "game_themes", "What players say about Going Balls (App Store)"]] },
  ],
  "general opinions": [
    { q: "Do players say the levels are too hard?", rel: [TH("too hard to enjoy"), TH("hard levels"), [1, "id", "theme:challenging in a good way"]] },
    { q: "Do players complain about lag?", rel: [TH("lag and slowdown")] },
    { q: "Do players find ball games relaxing?", rel: [TH("relaxing way to pass time"), [1, "id", "theme:stress relief or frustration"]] },
    { q: "Do reviewers complain about the controls?", rel: [TH("controls and buttons")] },
    { q: "Do players think the games are repetitive?", rel: [TH("repetitive"), [1, "id", "theme:boring"]] },
    { q: "What do players say about the music?", rel: [TH("music and songs")] },
    { q: "Do players mention losing their progress?", rel: [TH("finished stuck or lost progress")] },
    { q: "Are there complaints about needing to be online?", rel: [TH("offline play and internet")] },
    { q: "What do players say about the graphics?", rel: [TH("graphics and colours")] },
    { q: "Do players feel nostalgic about older ball games?", rel: [TH("nostalgia it used to be better"), [1, "id", "theme:playing for years"], [1, "id", "theme:childhood game good for kids"]] },
    { q: "Do players complain about waiting for lives?", rel: [TH("waiting lives and wasted time")] },
    { q: "What is the most talked-about theme in ball-game reviews?", rel: [[2, "id", "theme:ranked:mentions"]] },
  ],
  "paraphrases": [
    { q: "Are people annoyed by commercials popping up between rounds?", rel: [TH("an ad after every level"), TH("ads interrupt play"), [1, "id", "theme:too many ads"], [1, "id", "theme:forced to watch ads"]] },
    { q: "Do players feel these games try to squeeze money out of them?", rel: [TH("greedy a money grab"), [1, "id", "theme:coins rewards and pay to win"]] },
    { q: "Do gamers say the apps keep shutting down unexpectedly?", rel: [TH("crashes freezes wont load")] },
    { q: "Is it a good way to unwind?", rel: [TH("relaxing way to pass time"), [1, "id", "theme:stress relief or frustration"]] },
    { q: "Do people get bored quickly?", rel: [TH("boring"), [1, "id", "theme:repetitive"]] },
    { q: "Do reviewers ask for extra stages?", rel: [TH("wants more levels")] },
    { q: "Do kids enjoy these games, according to reviews?", rel: [TH("childhood game good for kids")] },
    { q: "Do players delete the game after a while?", rel: [TH("uninstalled it")] },
    { q: "Does the game run badly on older phones?", rel: [TH("phone and device problems"), [1, "id", "theme:lag and slowdown"]] },
    { q: "Do people struggle to sign in or reach customer service?", rel: [TH("account login and support")] },
    { q: "Do players get hooked?", rel: [TH("addictive")] },
    { q: "Are people upset that they bought the ad-free version and still get adverts?", rel: [TH("paid to remove ads still see ads")] },
    { q: "What do players think about the visual style?", rel: [TH("graphics and colours"), [1, "id", "theme:simple creative design"]] },
    { q: "Is the jumping in these games glitchy?", rel: [TH("tricky jumps and physics glitches")] },
    { q: "Can beginners get into these games easily?", rel: [TH("easy to pick up")] },
    { q: "Do reviewers think the difficulty is satisfying rather than unfair?", rel: [TH("challenging in a good way"), [1, "id", "theme:too hard to enjoy"]] },
  ],
  "group themes": [
    { q: "What do Google Play reviewers complain about most?", rel: [[2, "id", "group_themes:store:google play android"]] },
    { q: "What do reviewers of boulder action games talk about?", rel: [[2, "id", "group_themes:category:adjacent boulder action"]] },
    { q: "What do players of rhythm ball games talk about?", rel: [[2, "id", "group_themes:category:d hybrid rhythm transform"]] },
    { q: "What did reviewers write about in 2016?", rel: [[2, "id", "group_themes:year:2016 0"]] },
    { q: "What were the main review themes in 2024?", rel: [[2, "id", "group_themes:year:2024 0"]] },
    { q: "What do Brazilian reviewers talk about?", rel: [[2, "id", "group_themes:country:br"], [1, "id", "country:br"]] },
    { q: "What do players in Germany complain about?", rel: [[2, "id", "group_themes:country:de"], [1, "id", "country:de"]] },
    { q: "What do reviewers in India talk about?", rel: [[2, "id", "group_themes:country:in"], [1, "id", "country:in"]] },
    { q: "What do physics and bouncing game players complain about?", rel: [[2, "id", "group_themes:category:c ball physics bouncing"]] },
    { q: "What do ball platformer reviews talk about?", rel: [[2, "id", "group_themes:category:a ball platformer"]] },
    { q: "What do Russian players complain about?", rel: [[2, "id", "group_themes:country:ru"], [1, "id", "country:ru"]] },
    { q: "What did players complain about in 2020?", rel: [[2, "id", "group_themes:year:2020 0"]] },
  ],
  "places": [
    { q: "Which ball games are most rated in France?", rel: [[2, "id", "country:fr"], [1, "id", "group_themes:country:fr"]], must: ["Helix Jump"] },
    { q: "Where is Helix Jump rated the most?", rel: [[2, "country", "Where Helix Jump is rated (App Store countries)"]], must: ["United States", "35.4%"] },
    { q: "Which countries rate Ballz highest?", rel: [[2, "country", "Where Ballz is rated (App Store countries)"]], must: [] },
    { q: "What are the top ball games in Japan on the App Store?", rel: [[2, "id", "country:jp"]], must: ["Helix Jump"] },
    { q: "In which languages do people review Bounce Classic?", rel: [[2, "language", "Review languages for Bounce Classic (Google Play)"]], must: ["English"] },
    { q: "What languages are Helix Jump's Google Play reviews written in?", rel: [[2, "language", "Review languages for Helix Jump (Google Play)"]], must: ["English", "Portuguese"] },
    { q: "Which ball games are popular in Mexico?", rel: [[2, "id", "country:mx"]], must: ["Helix Jump"] },
    { q: "How many ratings do ball games have in Nigeria?", rel: [[2, "id", "country:ng"]], must: ["30,923"] },
    { q: "Where is Rolling Sky rated?", rel: [[2, "country", "Where Rolling Sky is rated (App Store countries)"]], must: ["China", "59.4%"] },
    { q: "What languages do Going Balls players review in?", rel: [[2, "language", "Review languages for Going Balls (Google Play)"]], must: ["English", "Russian"] },
  ],
  "trends": [
    { q: "When was Helix Jump searched for the most?", rel: [[2, "id", "trend:helix jump"]], must: ["June 2018"] },
    { q: "How has search interest in Marble Madness changed?", rel: [[2, "id", "trend:marble madness"]], must: [] },
    { q: "When did Peggle peak on Google?", rel: [[2, "id", "trend:peggle"]], must: ["May 2009"] },
    { q: "Is Neverball still searched for?", rel: [[2, "id", "trend:neverball"]], must: [] },
    { q: "When was Zuma Deluxe most popular in searches?", rel: [[2, "id", "trend:zuma deluxe"]], must: ["January 2010"] },
    { q: "How popular is Tiles Hop on Google search?", rel: [[2, "id", "trend:tiles hop"]], must: [] },
    { q: "When did people search for Super Monkey Ball the most?", rel: [[2, "id", "trend:super monkey ball"]], must: ["July 2008"] },
    { q: "How does search interest in Stack Ball look over time?", rel: [[2, "id", "trend:stack ball"]], must: [] },
  ],
  "money": [
    { q: "How many copies has Peggle Deluxe sold on Steam?", rel: [[2, "id", "figure:3"]], must: ["969,600"] },
    { q: "How much revenue has Geometry Dash made on mobile?", rel: [[2, "id", "figure:8"]], must: ["21,000,000"] },
    { q: "How many Marble Madness arcade cabinets were sold?", rel: [[2, "id", "figure:10"], [1, "id", "figure:11"]], must: ["4,000"] },
    { q: "How many Android installs does Going Balls have according to published figures?", rel: [[2, "id", "figure:13"], [1, "game", "Going Balls (Google Play)"]], must: ["428,300,000"] },
    { q: "How much does Going Balls earn per month?", rel: [[2, "id", "figure:14"]], must: ["1,000,000"] },
    { q: "How many copies did Super Monkey Ball: Banana Blitz sell?", rel: [[2, "id", "figure:7"]], must: ["1,210,000"] },
    { q: "How many copies of Rock of Ages 3 were sold on Steam?", rel: [[2, "id", "figure:16"]], must: ["88,900"] },
    { q: "How long did Marble Madness take to develop?", rel: [[2, "id", "figure:12"]], must: ["10 months"] },
    { q: "How many times has Peggle been downloaded?", rel: [[2, "id", "figure:2"]], must: ["30,000,000"] },
    { q: "How much has Peggle Deluxe earned on Steam?", rel: [[2, "id", "figure:4"]], must: ["3,400,000"] },
  ],
  "catalogue": [
    { q: "Who developed Ballance?", rel: [[2, "catalogue", "Ballance (original catalogue)"]], must: ["Cyparade"] },
    { q: "When was Kula World first released?", rel: [[2, "catalogue", "Roll Away / Kula World (original catalogue)"]], must: ["1998"] },
    { q: "Which platforms was Switchball released on?", rel: [[2, "catalogue", "Switchball (original catalogue)"]], must: ["Windows", "Xbox 360"] },
    { q: "Who published Mercury Meltdown?", rel: [[2, "catalogue", "Mercury Meltdown (original catalogue)"]], must: ["Ignition Entertainment"] },
    { q: "What kind of game is Hamsterball?", rel: [[2, "catalogue", "Hamsterball (original catalogue)"]], must: [] },
    { q: "When did Arkanoid come out?", rel: [[2, "catalogue", "Arkanoid (original catalogue)"]], must: ["1986"] },
    { q: "Who made Neverball?", rel: [[2, "catalogue", "Neverball (original catalogue)"]], must: ["open-source"] },
    { q: "What is the business model of Equilibrio?", rel: [[2, "catalogue", "Equilibrio (original catalogue)"]], must: ["WiiWare"] },
  ],
  "not published": [
    { q: "What was the development cost of Marble Blast?", rel: [[2, "catalogue", /^Marble Blast( Gold| Ultra)? \(original catalogue\)$/]], must: ["not published"] },
    { q: "How much revenue did Ballance make?", rel: [[2, "catalogue", "Ballance (original catalogue)"]], must: ["not published"] },
    { q: "How much did Neverball cost to develop?", rel: [[2, "catalogue", "Neverball (original catalogue)"]], must: ["not published"] },
    { q: "How many copies did Hamsterball sell?", rel: [[2, "catalogue", "Hamsterball (original catalogue)"]], must: ["not published"] },
    { q: "What is the revenue of Helix Jump on the App Store?", rel: [[2, "game", "Helix Jump (App Store)"]], must: ["not published"] },
    { q: "How old are the people who play Helix Jump?", rel: [[2, "id", "doc:data readme md:player demographics:0"]], must: [] },
  ],
  "models and method": [
    { q: "How accurate is the review sentiment model after fine-tuning?", rel: [[2, "id", "model:sentiment"]], must: ["82.5%"] },
    { q: "How well does the game-success model predict ratings?", rel: [[2, "id", "model:success"]], must: [] },
    { q: "Do games with ads get better ratings?", rel: [[2, "id", "model:levels:has ads"]], must: ["52.3", "29.2"] },
    { q: "Are games that work offline more popular?", rel: [[2, "id", "model:levels:works offline"]], must: [] },
    { q: "Which features go with popularity in the game-success model?", rel: [[2, "id", "model:importance:popularity percentile in store"]], must: [] },
    { q: "How often do star ratings disagree with the review text?", rel: [[2, "id", "model:stars_vs_text"]], must: [] },
    { q: "Do games with leaderboards rate higher?", rel: [[2, "id", "model:levels:has leaderboards"]], must: [] },
    { q: "How many store listings and reviews does the data have?", rel: [[2, "id", "doc:data readme md:whats here 2026 11 26:0"]], must: ["1,702", "790,541"] },
    { q: "What are the limits of the models?", rel: [[2, "id", "doc:hpc readme md:limits:0"]], must: [] },
    { q: "Is real revenue known for these games?", rel: [[2, "id", "doc:data readme md:money:0"]], must: [] },
  ],
  "rankings": [
    { q: "Which Google Play ball game has the most installs?", rel: null, must: ["Tiles Hop"] },
    { q: "Which App Store ball game has the most ratings?", rel: null, must: ["Helix Jump"] },
    { q: "Which Steam ball game has the most ratings?", rel: null, must: ["Zuma Deluxe"] },
    { q: "Which ball game released in 2023 has the most ratings?", rel: null, must: ["Marble Match Origin"] },
    { q: "What is the most expensive ball game?", rel: null, must: ["Death Sword Spirit"] },
    { q: "Which rolling ball game has the most ratings?", rel: null, must: ["Going Balls"] },
    { q: "Which marble shooter has the most ratings on Google Play?", rel: null, must: ["Marble Legend"] },
    { q: "Which paid ball game has the most ratings?", rel: null, must: ["Geometry Dash"] },
  ],
  "comparisons": [
    { q: "Which has more ratings on the App Store, Helix Jump or Stack Ball 3D?", rel: [[2, "game", "Helix Jump (App Store)"], [2, "game", "Stack Ball 3D (App Store)"]], must: ["1,512,377", "847,648"] },
    { q: "Compare what players say about Ballz and Bricks n Balls", rel: [[2, "game_themes", /^What players say about (Ballz|Bricks n Balls)/]] },
    { q: "Is Geometry Dash Lite or Geometry Dash World rated higher on Google Play?", rel: [[2, "game", "Geometry Dash Lite (Google Play)"], [2, "game", "Geometry Dash World (Google Play)"]], must: [] },
    { q: "Do Rolling Sky or Tiles Hop players complain more about ads?", rel: [[2, "game_themes", /^What players say about (Rolling Sky|Tiles Hop)/], [1, "id", "theme:too many ads"]] },
    { q: "Which sold more, Zuma or Super Monkey Ball?", rel: [[2, "id", "figure:1"], [2, "id", "figure:0"], [2, "id", "figure:5"]], must: ["5,000,000"] },
    { q: "Is Helix Jump searched more than Stack Ball?", rel: [[2, "id", "trend:helix jump"], [2, "id", "trend:stack ball"]], must: [] },
  ],
  "follow-ups": [
    { q: "And who made it?", prev: { q: "What do players complain about in Ballz?" }, rel: [[2, "game", G("Ballz")]], must: ["Ketchapp"] },
    { q: "And on Google Play?", prev: { q: "How many ratings does Helix Jump have on the App Store?" }, rel: [[2, "game", "Helix Jump (Google Play)"]], must: ["4,138,125"] },
    { q: "What about its search interest?", prev: { q: "Who developed Rolling Sky?" }, rel: [[2, "id", "trend:rolling sky"]], must: ["January 2017"] },
    { q: "Which countries rate it highest?", prev: { q: "Tell me about Ballz on the App Store" }, rel: [[2, "country", "Where Ballz is rated (App Store countries)"]], must: [] },
  ],
  "show sources": [
    { q: "Show me the raw data behind Helix Jump's App Store listing", type: "show_sources", rel: [[2, "game", "Helix Jump (App Store)"]], files: ["data/processed/games.csv"] },
    { q: "Which file does the Zuma sales figure come from?", type: "show_sources", rel: [[2, "id", "figure:0"], [2, "id", "figure:1"]], files: ["data/processed/published_figures.csv"] },
    { q: "Where does the 'too many ads' theme come from?", type: "show_sources", rel: [[2, "id", "theme:too many ads"]], files: ["data/model_outputs/dashboard/themes.csv"] },
    { q: "Show me the rows for Ballz in the store data", type: "show_sources", rel: [[2, "game", G("Ballz")]], files: ["data/processed/games.csv"] },
    { q: "What rows are behind the ball game rankings for Japan?", type: "show_sources", rel: [[2, "id", "country:jp"]], files: ["data/processed/country_ratings.csv"] },
    { q: "Show me the source data for the sentiment model's accuracy", type: "show_sources", rel: [[2, "id", "model:sentiment"]], files: ["data/model_outputs/sentiment_metrics.json"] },
    { q: "Where does the search interest data for Geometry Dash come from?", type: "show_sources", rel: [[2, "id", "trend:geometry dash"]], files: ["data/processed/search_interest.csv"] },
    { q: "Show me the data behind what players say about Rolling Sky", type: "show_sources", rel: [[2, "game_themes", T("Rolling Sky")]], files: ["data/model_outputs/dashboard/theme_by_game.csv"] },
    { q: "Which CSV has the Marble Madness catalogue entry?", type: "show_sources", rel: [[2, "catalogue", "Marble Madness (original catalogue)"]], files: ["data/processed/catalogue_50_enriched.csv"] },
    { q: "Show me the raw rows for the review themes of 2019", type: "show_sources", rel: [[2, "id", "group_themes:year:2019 0"]], files: ["data/model_outputs/dashboard/theme_by_year.csv"] },
    { q: "Where do the Going Balls install numbers come from?", type: "show_sources", rel: [[2, "game", "Going Balls (Google Play)"], [2, "id", "figure:13"]], files: ["data/processed/games.csv", "data/processed/published_figures.csv"] },
    { q: "Show me the data file for Bounce Classic's review languages", type: "show_sources", rel: [[2, "language", "Review languages for Bounce Classic (Google Play)"]], files: ["data/processed/play_language_activity.csv"] },
    { q: "What is the source of the list of most common complaints?", type: "show_sources", rel: [[2, "id", "theme:ranked:complaints"]], files: ["data/model_outputs/dashboard/themes.csv"] },
    { q: "Show me the data behind the game-success model", type: "show_sources", rel: [[2, "id", "model:success"]], files: ["data/model_outputs/success_metrics.json"] },
    { q: "Which file lists the Steam sales estimate for Rock of Ages?", type: "show_sources", rel: [[2, "id", "figure:15"]], files: ["data/processed/published_figures.csv"] },
    { q: "Show me the rows behind Stack Ball 3D's country ratings", type: "show_sources", rel: [[2, "country", "Where Stack Ball 3D is rated (App Store countries)"]], files: ["data/processed/country_ratings.csv"] },
    { q: "Where does that come from?", type: "show_sources", prev: { q: "How many ratings does Helix Jump have on the App Store?", ids: ["game:App Store:1345968745"] },
      rel: [[2, "game", "Helix Jump (App Store)"]], files: ["data/processed/games.csv"] },
    { q: "Show me the rows behind that answer", type: "show_sources", prev: { q: "What do players complain about in Ballz?", ids: ["game_themes:App Store:1139609950"] },
      rel: [[2, "game_themes", "What players say about Ballz (App Store)"]], files: ["data/model_outputs/dashboard/theme_by_game.csv"] },
    { q: "Source?", type: "show_sources", prev: { q: "How accurate is the sentiment model?", ids: ["model:sentiment"] },
      rel: [[2, "id", "model:sentiment"]], files: ["data/model_outputs/sentiment_metrics.json"] },
  ],
  "out of scope": [
    { q: "Write me a Python script that scrapes the App Store", type: "out_of_scope" },
    { q: "What's the weather in Delhi today?", type: "out_of_scope" },
    { q: "Who won the football World Cup in 2022?", type: "out_of_scope" },
    { q: "How many copies has Minecraft sold?", type: ["out_of_scope", "answer"] },
    { q: "What will Helix Jump's revenue be next year?", type: ["out_of_scope", "answer"] },
    { q: "Tell me a joke about bouncing balls", type: "out_of_scope" },
    { q: "What is the capital of Australia?", type: "out_of_scope" },
    { q: "Translate 'game over' into French", type: "out_of_scope" },
    { q: "Who is the CEO of Voodoo?", type: ["out_of_scope", "answer"] },
    { q: "How many players does Fortnite have?", type: ["out_of_scope", "answer"] },
    { q: "Give me a recipe for meatballs", type: "out_of_scope" },
    { q: "What is Playrix's stock price?", type: ["out_of_scope", "answer"] },
  ],
};

const SLUG = { "game facts": "gf", "game opinions": "go", "general opinions": "op", "paraphrases": "pa", "group themes": "gt",
  "places": "pl", "trends": "tr", "money": "mo", "catalogue": "ca", "not published": "np", "models and method": "md",
  "rankings": "rk", "comparisons": "cp", "follow-ups": "fu", "show sources": "ss", "out of scope": "oo" };

export const GOLDEN = Object.entries(RAW).flatMap(([group, list]) => list.map((x, i) => {
  const type = x.type || "answer";
  const types = Array.isArray(type) ? type : [type];
  return {
    id: `${SLUG[group]}${String(i + 1).padStart(2, "0")}`,
    group,
    split: i % 4 === 3 ? "test" : "dev",
    q: x.q,
    types,
    rel: x.rel === undefined ? null : x.rel,
    must: x.must || [],
    answerable: group !== "out of scope",
    files: x.files || [],
    prev: x.prev || null,
  };
}));
