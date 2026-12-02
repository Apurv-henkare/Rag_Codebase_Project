"""Build the "Ask the data" search index for the dashboard: dashboard/src/rag/index.json.

Every chunk is a short, self-contained card of text plus the raw numbers behind it.
Numbers are written into the text with put(), which records them as facts, so the
page can check an answer's numbers against what the card says.

Run from business/:  .venv/Scripts/python -I scripts/rag_index.py   (or: cd dashboard && npm run rag)
"""

import json
import math
import re
from datetime import date
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
PROC = ROOT / "data" / "processed"
OUT = ROOT / "data" / "model_outputs"
DASH = OUT / "dashboard"
TARGET = ROOT / "dashboard" / "src" / "rag" / "index.json"

REVIEWS_PER_GAME = 32          # cap per game, balanced by model sentiment
REVIEW_MIN_CHARS = 80
REVIEW_PIECE_CHARS = 360       # longer reviews are cut at a sentence end and marked with …
MAX_BYTES = 6 * 1024 * 1024

COUNTRY = {
    "ae": "United Arab Emirates", "au": "Australia", "br": "Brazil", "ca": "Canada", "cn": "China",
    "de": "Germany", "es": "Spain", "fr": "France", "gb": "United Kingdom", "id": "Indonesia",
    "in": "India", "it": "Italy", "jp": "Japan", "kr": "South Korea", "mx": "Mexico", "my": "Malaysia",
    "ng": "Nigeria", "nl": "Netherlands", "ph": "Philippines", "pl": "Poland", "ru": "Russia",
    "sa": "Saudi Arabia", "se": "Sweden", "sg": "Singapore", "th": "Thailand", "tr": "Turkey",
    "tw": "Taiwan", "us": "United States", "vn": "Vietnam", "za": "South Africa",
}
LANG = {
    "en": "English", "es": "Spanish", "pt": "Portuguese", "hi": "Hindi", "id": "Indonesian",
    "ru": "Russian", "tr": "Turkish", "fr": "French", "de": "German", "ar": "Arabic",
    "vi": "Vietnamese", "ja": "Japanese", "ko": "Korean", "th": "Thai",
}
DEMONYM = {
    "au": {"australian"}, "br": {"brazilian"}, "ca": {"canadian"}, "cn": {"chinese"}, "de": {"german"}, "es": {"spanish"},
    "fr": {"french"}, "id": {"indonesian"}, "in": {"indian"}, "it": {"italian"}, "jp": {"japanese"}, "kr": {"korean", "korea"},
    "mx": {"mexican"}, "my": {"malaysian"}, "ng": {"nigerian"}, "nl": {"dutch", "holland"}, "ph": {"filipino"}, "pl": {"polish"},
    "ru": {"russian"}, "sa": {"saudi"}, "se": {"swedish"}, "sg": {"singaporean"}, "th": {"thai"}, "tr": {"turkish", "turkiye"},
    "tw": {"taiwanese"}, "vn": {"vietnamese"}, "za": {"south african"}, "ae": {"uae", "emirati", "emirates"},
}
CATEGORY = {
    "A: Ball platformer": "Ball platformers",
    "B: Rolling ball": "Rolling ball",
    "C: Ball physics & bouncing": "Physics and bouncing",
    "D: Hybrid / rhythm & transform": "Rhythm and hybrid",
    "Adjacent: marble shooter": "Marble shooters",
    "Adjacent: boulder action": "Boulder action",
    "Unclassified": "Not classified",
}
STORE = {"Google Play (Android)": "Google Play", "App Store (iOS)": "App Store", "Steam (PC)": "Steam"}
# single words too common in questions to count as a game name on their own
GENERIC = {
    "ball", "balls", "bounce", "bouncing", "marble", "marbles", "roll", "rolling", "jump", "bricks",
    "brick", "game", "games", "puzzle", "run", "drop", "hop", "dash", "crash", "color", "colour",
    "blast", "tiles", "fall", "physics", "classic", "free", "pro", "lite", "world", "sky", "rush",
    "red", "blue", "magic", "super", "space", "racing", "race", "shooter", "jumper", "breaker",
}


# ---------- helpers ----------

def val(x):
    """NaN/blank -> None, numpy scalars -> python."""
    if x is None:
        return None
    if isinstance(x, float) and math.isnan(x):
        return None
    if isinstance(x, str):
        x = x.strip()
        return x or None
    try:
        if pd.isna(x):
            return None
    except (TypeError, ValueError):
        pass
    return x.item() if hasattr(x, "item") else x


def norm(s):
    s = str(s).lower()
    s = re.sub(r"[’'`]", "", s)
    s = re.sub(r"[^0-9a-zÀ-ɏ]+", " ", s)
    return s.strip()


def fmt_int(n):
    return f"{int(round(n)):,}"


def fmt_num(n, places=1):
    n = float(n)
    if abs(n - round(n)) < 1e-9:
        return fmt_int(n)
    s = f"{n:,.{places}f}".rstrip("0").rstrip(".")
    return s


def fmt_pct(share, places=1):
    return fmt_num(share * 100, places) + "%"


def fmt_money(n):
    n = float(n)
    if n >= 100:
        return "$" + fmt_int(n)
    return "$" + f"{n:,.2f}"


class Card:
    """One chunk being written. put() writes a number and records it as a fact."""

    def __init__(self, kind, key, title, ref):
        self.kind, self.key, self.title, self.ref = kind, key, title, ref
        self.parts, self.facts, self.entities, self.caveat = [], {}, [], None

    def put(self, name, value, text):
        self.facts[name] = value
        return text

    def add(self, sentence):
        if sentence:
            self.parts.append(sentence.strip())

    def done(self):
        text = " ".join(self.parts)
        return {
            "id": f"{self.kind}:{self.key}",
            "kind": self.kind,
            "title": self.title,
            "text": text,
            "facts": self.facts,
            "ref": self.ref,
            "entities": sorted(set(self.entities)),
            "caveat": self.caveat,
        }


ENTITIES = {}   # key -> {"name", "type", "aliases": set}


def entity(etype, name, aliases=()):
    key = f"{etype}:{norm(name)}"
    e = ENTITIES.setdefault(key, {"name": str(name), "type": etype, "aliases": set()})
    for a in (name, *aliases):
        a = norm(a)
        if len(a) < 3:
            continue
        if " " not in a and a in GENERIC:
            continue
        e["aliases"].add(a)
    return key


def game_aliases(title):
    t = str(title)
    out = {t}
    head = re.split(r"\s+[-–—:|(]\s*|[:|(]", t)[0].strip()
    if head and head != t:
        out.add(head)
    # "Stack Ball 3D" -> "Stack Ball", "Geometry Dash Lite" -> "Geometry Dash"
    for x in list(out):
        short = re.sub(r"(\s+(3d|2d|hd|lite|classic|deluxe|free|pro|game|games|online|original|remastered|\d+))+$", "", x, flags=re.I)
        if short and short != x and len(short.split()) >= 2:
            out.add(short)
    return out


# ---------- builders ----------

def build_games(games, title_entity):
    chunks = []
    for _, r in games.iterrows():
        g = {k: val(v) for k, v in r.items()}
        store = STORE.get(g["platform"], g["platform"])
        c = Card("game", f"{store}:{g['store_id']}", f"{g['title']} ({store})", f"games.csv · {g['platform']} · {g['store_id']}")
        c.entities += [title_entity(g), entity("store", store)]
        cat = CATEGORY.get(g.get("ball_game_category"))
        if cat:
            c.entities.append(entity("category", cat))
        by = f", by {g['developer']}" if g.get("developer") else ""
        c.add(f"{g['title']} is a ball game on {g['platform']}{by}.")
        if cat:
            c.add(f"Category: {cat}.")
        if g.get("release_year"):
            yrs = ""
            if g.get("years_on_market") is not None:
                yrs = f" ({c.put('years_on_market', g['years_on_market'], fmt_num(g['years_on_market']))} years on the market)"
            c.add(f"Released in {c.put('release_year', int(g['release_year']), str(int(g['release_year'])))}{yrs}.")
        money = []
        if g.get("is_free") is True or g.get("price_usd") == 0:
            money.append("free to download")
        elif g.get("price_usd") is not None:
            money.append("price " + c.put("price_usd", g["price_usd"], fmt_money(g["price_usd"])) + " on the collection day")
        if g.get("has_ads") is True:
            money.append("shows ads")
        elif g.get("has_ads") is False:
            money.append("no ads listed")
        if g.get("has_iap") is True:
            iap = f" ({g['iap_price_range']} per item)" if g.get("iap_price_range") else ""
            money.append("has in-app purchases" + iap)
        elif g.get("has_iap") is False:
            money.append("no in-app purchases listed")
        if money:
            c.add("Business model: " + "; ".join(money) + ".")
        if g.get("installs_low") is not None:
            lo = c.put("installs_low", g["installs_low"], fmt_int(g["installs_low"]))
            hi = g.get("installs_high")
            rng = f"{lo} to {c.put('installs_high', hi, fmt_int(hi))}" if hi is not None and hi != g["installs_low"] else f"{lo}+"
            kind = g.get("installs_kind") or ""
            c.add(f"Installs or owners: {rng} ({kind}).")
        elif store == "App Store":
            c.add("Installs: not published (Apple publishes no install counts).")
        rat = []
        if g.get("rating_count") is not None:
            rat.append(c.put("rating_count", g["rating_count"], fmt_int(g["rating_count"])) + " ratings")
        if g.get("stars_5") is not None:
            rat.append("average " + c.put("stars_5", g["stars_5"], fmt_num(g["stars_5"], 2)) + " stars")
        if g.get("rating_score_100") is not None:
            rat.append("rating score " + c.put("rating_score_100", g["rating_score_100"], fmt_num(g["rating_score_100"])) + " out of 100")
        if g.get("text_review_count") is not None:
            rat.append(c.put("text_review_count", g["text_review_count"], fmt_int(g["text_review_count"])) + " written reviews")
        if rat:
            c.add("Ratings: " + ", ".join(rat) + ".")
        shares = [(s, g.get(f"share_{s}star")) for s in (5, 4, 3, 2, 1)]
        if all(v is not None for _, v in shares):
            c.add("Share of ratings by stars: " + ", ".join(
                f"{s} stars {c.put(f'share_{s}star', v, fmt_pct(v))}" for s, v in shares) + ".")
        if g.get("ratings_per_year") is not None:
            c.add("Ratings per year on the market: " + c.put("ratings_per_year", g["ratings_per_year"], fmt_int(g["ratings_per_year"])) + ".")
        if g.get("est_revenue_low_usd") is not None:
            lo = c.put("est_revenue_low_usd", g["est_revenue_low_usd"], fmt_money(g["est_revenue_low_usd"]))
            hi = c.put("est_revenue_high_usd", g["est_revenue_high_usd"], fmt_money(g["est_revenue_high_usd"]))
            c.add(f"Estimated revenue of {g['title']}: {lo} to {hi} (owners × price on the collection day).")
            c.caveat = "Revenue here is a rough estimate (owners × price): it ignores discounts, refunds, regional prices, the store's cut and in-game purchases."
        else:
            c.add(f"Revenue of {g['title']}: not published for this listing.")
        if g.get("median_playtime_min") is not None:
            c.add("Median playtime per owner: " + c.put("median_playtime_min", g["median_playtime_min"], fmt_int(g["median_playtime_min"])) + " minutes.")
        if g.get("metacritic_score") is not None:
            c.add("Metacritic score: " + c.put("metacritic_score", g["metacritic_score"], fmt_int(g["metacritic_score"])) + ".")
        if g.get("control_type") and g["control_type"] != "unspecified":
            c.add(f"Controls: {g['control_type']}.")
        feats = [lbl for col, lbl in [
            ("has_level_editor", "level editor"), ("has_leaderboards", "leaderboards"), ("has_multiplayer", "multiplayer"),
            ("has_checkpoints", "checkpoints"), ("has_skins", "skins"), ("has_boss_fights", "boss fights"),
            ("works_offline", "works offline"), ("mentions_physics", "physics"), ("mentions_bounce", "bouncing or jumping"),
            ("mentions_roll", "rolling")] if g.get(col) is True]
        if feats:
            c.add("Its store description mentions: " + ", ".join(feats) + ".")
        if g.get("levels_advertised") is not None:
            c.add("Levels advertised: " + c.put("levels_advertised", g["levels_advertised"], fmt_int(g["levels_advertised"])) + ".")
        if g.get("genres"):
            c.add(f"Genres: {g['genres']}.")
        if g.get("description"):
            d = re.sub(r"\s+", " ", str(g["description"]))[:90]
            c.add(f"Store description starts: \"{d}\"")
        chunks.append(c.done())
    return chunks


CAT_LABELS = [
    ("series", "Series"), ("first_release_year", "First released"), ("release_platforms_and_dates", "Platforms and dates"),
    ("developer", "Developer"), ("publisher", "Publisher"), ("gameplay_category", "Gameplay category"),
    ("core_gameplay", "Core gameplay"), ("distribution_and_business_model", "Distribution and business model"),
    ("public_review_or_score_evidence", "Review scores"), ("development_cost", "Development cost"),
    ("revenue", "Revenue"), ("sales_or_downloads", "Sales or downloads"), ("confidence_and_data_status", "Data confidence"),
    ("research_notes", "Research notes"),
]


def build_catalogue(cat):
    chunks = []
    for _, r in cat.iterrows():
        g = {k: val(v) for k, v in r.items()}
        c = Card("catalogue", g["game_id"], f"{g['game_title']} (original catalogue)", f"ball_game_intelligence_consolidated.csv · {g['game_id']}")
        extra = set()
        if g.get("series") and "nokia" in str(g["series"]).lower():
            extra.add("nokia " + g["game_title"])
        c.entities.append(entity("game", g["game_title"], game_aliases(g["game_title"]) | extra))
        c.add(f"{g['game_title']} is game {g['game_id']} in the original 50-game ball-game catalogue.")
        for col, lbl in CAT_LABELS:
            v = g.get(col)
            if v is None:
                if col in ("development_cost", "revenue", "sales_or_downloads"):
                    c.add(f"{lbl} of {g['game_title']}: not published.")
                continue
            if col == "first_release_year":
                v = c.put(col, int(float(v)), str(int(float(v))))
            name = f" of {g['game_title']}" if col in ("development_cost", "revenue", "sales_or_downloads") else ""
            c.add(f"{lbl}{name}: {v}.".replace("..", "."))
        if g.get("primary_source_url"):
            c.add(f"Source: {g['primary_source_url']}")
        chunks.append(c.done())
    return chunks


def build_figures(fig):
    chunks = []
    for i, r in fig.iterrows():
        g = {k: val(v) for k, v in r.items()}
        c = Card("figure", str(i), f"{g['game']}: {g['metric'].replace('_', ' ')}", f"published_figures.csv · row {i + 1}")
        c.entities.append(entity("game", g["game"], game_aliases(g["game"]) | {re.sub(r"\s*\(.*\)", "", g["game"])}))
        lo, hi = g.get("value_low"), g.get("value_high")
        if lo is not None and hi is not None and lo != hi:
            amount = f"{c.put('value_low', lo, fmt_int(lo))} to {c.put('value_high', hi, fmt_int(hi))}"
        elif lo is not None:
            amount = c.put("value_low", lo, fmt_int(lo))
        else:
            amount = "unknown"
        c.add(f"Published figure for {g['game']}: {g['metric'].replace('_', ' ')} {amount} {g.get('unit') or ''}, as of {g.get('as_of')}.")
        c.add(f"Source: {g.get('source_kind')}; confidence {g.get('confidence')}.")
        if g.get("note"):
            c.add(f"Note: {g['note']}")
        if g.get("source_url"):
            c.add(f"URL: {g['source_url']}")
        chunks.append(c.done())
    return chunks


def theme_line(c, prefix, r):
    m = c.put(f"{prefix}mentions", r["mentions"], fmt_int(r["mentions"]))
    p = c.put(f"{prefix}share_positive", r["share_positive"], fmt_pct(r["share_positive"]))
    n = c.put(f"{prefix}share_negative", r["share_negative"], fmt_pct(r["share_negative"]))
    return f"{r['theme']}: {m} mentions, {p} positive, {n} negative"


def build_themes(themes):
    chunks = []
    for _, r in themes.iterrows():
        c = Card("theme", norm(r["theme"]), f"Theme: {r['theme']}", f"model_outputs/dashboard/themes.csv · {r['theme']}")
        c.entities.append(entity("theme", r["theme"]))
        c.add(f"Review theme \"{r['theme']}\" (group: {r['theme_group']}).")
        c.add("Across all ball-game reviews, " + theme_line(c, "", r) + ".")
        c.add("That is " + c.put("share_of_mentions", r["share_of_mentions"], fmt_pct(r["share_of_mentions"], 2)) + " of all theme mentions.")
        if val(r["praise_quotes"]):
            c.add("Example praise: " + "; ".join(f"\"{q.strip()}\"" for q in str(r["praise_quotes"]).split("|")[:4]) + ".")
        if val(r["complaint_quotes"]):
            c.add("Example complaints: " + "; ".join(f"\"{q.strip()}\"" for q in str(r["complaint_quotes"]).split("|")[:4]) + ".")
        c.caveat = "Themes come from clustering review clauses (k-means); a mention is one review talking about one theme."
        chunks.append(c.done())
    # ranked overviews, so "the most common complaint" has one passage that answers it
    specific = themes[themes.theme_group != "General reaction"]
    for key, col, label in (("complaints", "negative", "Most common complaints"), ("praise", "positive", "Most common praise"),
                            ("mentions", "mentions", "Most talked-about themes")):
        top = specific.sort_values(col, ascending=False).head(10)
        c = Card("theme", f"ranked:{key}", f"{label} across all ball-game reviews", "model_outputs/dashboard/themes.csv · ranked")
        word = {"negative": "negative mentions", "positive": "positive mentions", "mentions": "mentions"}[col]
        c.add(f"{label} across all ball-game reviews, ranked by {word} (general reactions like \"good game\" left out): " + "; ".join(
            f"{i + 1}. {r['theme']} ({c.put(f'{norm(r.theme)}.{col}', r[col], fmt_int(r[col]))} {word}, "
            f"{c.put(f'{norm(r.theme)}.neg', r['share_negative'], fmt_pct(r['share_negative']))} negative)"
            for i, (_, r) in enumerate(top.iterrows())) + ".")
        c.entities += [entity("theme", t) for t in top.theme]
        c.caveat = "Themes come from clustering review clauses (k-means); a mention is one review talking about one theme."
        chunks.append(c.done())
    return chunks


def build_game_themes(tbg, gsent, title_entity_by_id):
    chunks = []
    specific = tbg[tbg.theme_group != "General reaction"]
    for (plat, sid), grp in specific.groupby(["platform", "store_id"]):
        store = STORE.get(plat, plat)
        title = grp.title.iloc[0]
        c = Card("game_themes", f"{store}:{sid}", f"What players say about {title} ({store})", f"model_outputs/dashboard/theme_by_game.csv · {sid}")
        ek = title_entity_by_id.get(str(sid))
        if ek:
            c.entities.append(ek)
        c.entities.append(entity("store", store))
        s = gsent[(gsent.store_id.astype(str) == str(sid)) & (gsent.platform == plat)]
        if len(s):
            s = s.iloc[0]
            c.add(f"Reviews of {title} on {store}: {c.put('reviews', s['reviews'], fmt_int(s['reviews']))} reviews analysed.")
            c.add("Positive share: " + c.put("star_positive_share", s["star_positive_share"], fmt_pct(s["star_positive_share"]))
                  + " by stars and " + c.put("model_positive_share", s["model_positive_share"], fmt_pct(s["model_positive_share"]))
                  + " by the text model; negative by the text model " + c.put("model_negative_share", s["model_negative_share"], fmt_pct(s["model_negative_share"])) + ".")
            if val(s["most_praised_theme"]):
                c.add(f"Most praised theme: {s['most_praised_theme']}.")
            if val(s["most_criticised_theme"]):
                c.add(f"Most criticised theme: {s['most_criticised_theme']}.")
        top = grp.sort_values("mentions", ascending=False).head(6)
        c.add("Themes players talk about most: " + "; ".join(theme_line(c, f"{norm(r['theme'])}.", r) for _, r in top.iterrows()) + ".")
        praise = grp.sort_values("positive", ascending=False).head(3)
        c.add("Most praise: " + ", ".join(f"{r['theme']} ({c.put(norm(r['theme']) + '.positive', r['positive'], fmt_int(r['positive']))} positive mentions)" for _, r in praise.iterrows()) + ".")
        comp = grp.sort_values("negative", ascending=False).head(3)
        c.add("Most complaints: " + ", ".join(f"{r['theme']} ({c.put(norm(r['theme']) + '.negative', r['negative'], fmt_int(r['negative']))} negative mentions)" for _, r in comp.iterrows()) + ".")
        lift = grp[grp.mentions >= 20].sort_values("lift_vs_category", ascending=False).head(3)
        if len(lift):
            c.add("Talked about more than in similar games: " + ", ".join(
                f"{r['theme']} ({c.put(norm(r['theme']) + '.lift', r['lift_vs_category'], fmt_num(r['lift_vs_category'], 2))}× the category rate)" for _, r in lift.iterrows()) + ".")
        c.entities += [entity("theme", t) for t in top.theme]
        c.caveat = "Theme counts follow the review sample (newest 10,000 English Google Play reviews per game dominate)."
        chunks.append(c.done())
    return chunks


def build_group_themes(df, col, label, etype, name_of, ref):
    chunks = []
    specific = df[df.theme_group != "General reaction"]
    for key, grp in specific.groupby(col):
        name = name_of(key)
        c = Card("group_themes", f"{etype}:{norm(key)}", f"Review themes: {label} {name}", f"model_outputs/dashboard/{ref} · {key}")
        if etype in ("category", "store", "country"):
            c.entities.append(entity(etype, name))
        top = grp.sort_values("mentions", ascending=False).head(6)
        c.add(f"Review themes for {label} {name}. Most talked about: " + "; ".join(theme_line(c, f"{norm(r['theme'])}.", r) for _, r in top.iterrows()) + ".")
        praise = grp.sort_values("positive", ascending=False).head(3)
        comp = grp.sort_values("negative", ascending=False).head(3)
        c.add("Most praise: " + ", ".join(praise.theme) + ". Most complaints: " + ", ".join(comp.theme) + ".")
        c.entities += [entity("theme", t) for t in top.theme]
        if etype == "country":
            c.caveat = "Country themes come only from App Store reviews: 10 country stores, the 500 newest reviews per country, 30 most-rated iOS games."
        chunks.append(c.done())
    return chunks


def build_countries(cr, title_entity_by_id):
    chunks = []
    for code, grp in cr.groupby("country"):
        name = COUNTRY.get(code, code)
        c = Card("country", code, f"Ball games in {name} (App Store)", f"country_ratings.csv · country {code}")
        c.entities.append(entity("country", name, DEMONYM.get(code, set())))
        total = grp.rating_count.sum()
        c.add(f"In the {name} App Store, {c.put('games', len(grp), fmt_int(len(grp)))} ball games have ratings, "
              f"{c.put('ratings', total, fmt_int(total))} ratings in all.")
        rated = grp[grp.avg_rating.notna() & (grp.rating_count > 0)]
        if len(rated):
            w = (rated.avg_rating * rated.rating_count).sum() / rated.rating_count.sum()
            c.add("Rating-weighted average: " + c.put("avg_rating", round(w, 2), fmt_num(round(w, 2), 2)) + " stars.")
        top = grp.sort_values("rating_count", ascending=False).head(6)
        c.add("Most-rated games there: " + "; ".join(
            f"{r['title']} ({c.put(norm(r['title']) + '.ratings', r['rating_count'], fmt_int(r['rating_count']))} ratings"
            + (f", {c.put(norm(r['title']) + '.avg', r['avg_rating'], fmt_num(r['avg_rating'], 2))} stars" if val(r['avg_rating']) is not None else "") + ")"
            for _, r in top.iterrows()) + ".")
        c.caveat = "Country is the App Store country where the rating was given, a stand-in for where players are."
        chunks.append(c.done())
    for sid, grp in cr.groupby("store_id"):
        total = grp.rating_count.sum()
        if total <= 0:
            continue
        title = grp.title.iloc[0]
        c = Card("country", f"game:{sid}", f"Where {title} is rated (App Store countries)", f"country_ratings.csv · {sid}")
        ek = title_entity_by_id.get(str(sid))
        if ek:
            c.entities.append(ek)
        c.entities.append(entity("store", "App Store"))
        top = grp.sort_values("rating_count", ascending=False).head(6)
        c.add(f"{title} on the App Store has {c.put('ratings', total, fmt_int(total))} ratings across {c.put('countries', len(grp), fmt_int(len(grp)))} country stores checked.")
        c.add("Top countries by ratings: " + "; ".join(
            f"{COUNTRY.get(r['country'], r['country'])} {c.put(r['country'] + '.share', r['share_of_game_ratings'], fmt_pct(r['share_of_game_ratings']))} of its ratings"
            + (f" (average {c.put(r['country'] + '.avg', r['avg_rating'], fmt_num(r['avg_rating'], 2))} stars)" if val(r['avg_rating']) is not None else "")
            for _, r in top.iterrows()) + ".")
        best = grp[grp.rating_count >= 20].sort_values("avg_rating", ascending=False).head(3)
        if len(best) >= 2:
            c.add("Highest average rating (countries with 20+ ratings): " + ", ".join(
                f"{COUNTRY.get(r['country'], r['country'])} {c.put(r['country'] + '.avg', r['avg_rating'], fmt_num(r['avg_rating'], 2))}" for _, r in best.iterrows()) + ".")
        c.entities += [entity("country", COUNTRY.get(x, x)) for x in top.country]
        c.caveat = "Country is the App Store country where the rating was given, a stand-in for where players are."
        chunks.append(c.done())
    return chunks


def build_languages(pl, title_entity_by_id):
    chunks = []
    for sid, grp in pl.groupby("store_id"):
        title = grp.title.iloc[0]
        c = Card("language", sid, f"Review languages for {title} (Google Play)", f"play_language_activity.csv · {sid}")
        ek = title_entity_by_id.get(str(sid))
        if ek:
            c.entities.append(ek)
        c.entities.append(entity("store", "Google Play"))
        top = grp.sort_values("reviews_per_day", ascending=False).head(8)
        c.add(f"{title} on Google Play, reviews per day in each language over the last 30 days: " + "; ".join(
            f"{LANG.get(r['lang'], r['lang'])} {c.put(r['lang'] + '.per_day', r['reviews_per_day'], fmt_num(r['reviews_per_day'], 2))}"
            + (f" (average {c.put(r['lang'] + '.stars', r['avg_stars'], fmt_num(r['avg_stars'], 2))} stars)" if val(r['avg_stars']) is not None else "")
            for _, r in top.iterrows()) + ".")
        c.caveat = "Language is not country: Indian players, for example, mostly review in English, so Hindi undercounts India."
        chunks.append(c.done())
    return chunks


def build_trends(si):
    chunks = []
    si = si.copy()
    si["month"] = pd.to_datetime(si["month"])
    for term, grp in si.groupby("term"):
        grp = grp.sort_values("month")
        c = Card("trend", norm(term), f"Search interest: {term}", f"search_interest.csv · {term}")
        c.entities.append(entity("game", re.sub(r"\s+(game|nokia)$", "", term, flags=re.I), {term}))
        peak = grp.loc[grp.interest.idxmax()]
        c.add(f"Google search interest for \"{term}\" (monthly, 2004–2026, all terms on one shared scale).")
        c.add("Peak: " + c.put("peak_interest", peak.interest, fmt_num(peak.interest)) + f" in {peak.month:%B %Y}.")
        nz = grp[grp.interest > 0]
        if len(nz):
            c.add(f"First month with any interest: {nz.month.iloc[0]:%B %Y}.")
        last = grp.tail(12)
        c.add("Average over the last 12 months: " + c.put("last12_avg", round(last.interest.mean(), 1), fmt_num(round(last.interest.mean(), 1))) + ".")
        yearly = grp.groupby(grp.month.dt.year).interest.mean().round(1)
        c.add("Yearly average: " + ", ".join(f"{y} {c.put(f'year.{y}', v, fmt_num(v))}" for y, v in yearly.items()) + ".")
        c.caveat = "Google Trends interest is relative, not a count of searches."
        chunks.append(c.done())
    return chunks


def build_other_titles(ot):
    chunks = []
    for i, r in ot.iterrows():
        g = {k: val(v) for k, v in r.items()}
        c = Card("title", str(i), f"{g['title']} ({g['source'].split(' (')[0]})", f"other_titles.csv · row {i + 1}")
        bits = [f"{g['title']}: ball game in {g['source']}"]
        if g.get("year"):
            bits.append("from " + c.put("year", int(g["year"]), str(int(g["year"]))))
        if g.get("platform"):
            bits.append(f"on {g['platform']}")
        c.add(" ".join(bits) + ".")
        if g.get("price_usd") is not None:
            c.add("Price: " + c.put("price_usd", g["price_usd"], fmt_money(g["price_usd"])) + ".")
        if g.get("genre_tags"):
            c.add(f"Tags: {g['genre_tags']}.")
        c.caveat = "Titles outside the three stores: no ratings, installs or revenue are available for them."
        chunks.append(c.done())
    return chunks


def build_models():
    chunks = []
    sm = json.loads((OUT / "sentiment_metrics.json").read_text(encoding="utf-8"))
    c = Card("model", "sentiment", "Review sentiment model: how accurate it is", "model_outputs/sentiment_metrics.json")
    b, a = sm["before_fine_tuning"], sm.get("after_fine_tuning") or sm.get("fine_tuned")
    c.add(f"The review sentiment model is {sm['base_model']} fine-tuned on {c.put('train_texts', sm['train_texts'], fmt_int(sm['train_texts']))} review texts "
          f"in {c.put('train_minutes', sm['train_minutes'], fmt_num(sm['train_minutes']))} minutes.")
    c.add(f"It was tested on {c.put('test_texts', sm['test_texts'], fmt_int(sm['test_texts']))} reviews from {c.put('test_games', sm['test_games'], fmt_int(sm['test_games']))} games it never saw.")
    c.add("Before fine-tuning: accuracy " + c.put("before_accuracy", b["accuracy"], fmt_pct(b["accuracy"])) + ", macro F1 " + c.put("before_f1", b["macro_f1"], fmt_num(b["macro_f1"], 2)) + ".")
    if a:
        c.add("After fine-tuning: accuracy " + c.put("after_accuracy", a["accuracy"], fmt_pct(a["accuracy"])) + ", macro F1 " + c.put("after_f1", a["macro_f1"], fmt_num(a["macro_f1"], 2)) + ".")
        pc = a.get("per_class", {})
        if pc:
            c.add("F1 per class after fine-tuning: " + ", ".join(
                f"{k} {c.put(k + '.f1', pc[k]['f1-score'], fmt_num(pc[k]['f1-score'], 2))}" for k in ("negative", "neutral", "positive") if k in pc) + ".")
    c.add(f"Note: {sm.get('note', '')}")
    chunks.append(c.done())

    su = json.loads((OUT / "success_metrics.json").read_text(encoding="utf-8"))
    c = Card("model", "success", "Game-success model: how well it predicts", "model_outputs/success_metrics.json")
    for k, lbl in (("rating_percentile_in_store", "rating"), ("popularity_percentile_in_store", "popularity")):
        m = su[k]
        c.add(f"Predicting {lbl} (percentile within its store) over {c.put(k + '.listings', m['listings'], fmt_int(m['listings']))} listings: "
              f"R² {c.put(k + '.r2', m['r2'], fmt_num(m['r2'], 3))}, mean absolute error {c.put(k + '.mae', m['mae'], fmt_num(m['mae'], 2))} "
              f"vs {c.put(k + '.base', m['baseline_mae_predict_average'], fmt_num(m['baseline_mae_predict_average'], 2))} for always guessing the average.")
    c.add("The model is weak: no signal for rating and little for popularity. It shows associations in store data, not causes.")
    chunks.append(c.done())

    imp = pd.read_csv(DASH / "success_importance.csv")
    for target, grp in imp.groupby("target"):
        c = Card("model", f"importance:{norm(target)}", f"What goes with {target.replace('_', ' ')} (game-success model)", "model_outputs/dashboard/success_importance.csv")
        top = grp.sort_values("importance_r2_drop", ascending=False).head(8)
        c.add(f"Store-page features that matter most for {target.replace('_', ' ')} (drop in R² when the feature is shuffled): " + ", ".join(
            f"{r['feature']} {c.put(norm(r['feature']), r['importance_r2_drop'], fmt_num(r['importance_r2_drop'], 3))}" for _, r in top.iterrows()) + ".")
        c.caveat = "The game-success model is weak (rating R² 0.00, popularity R² 0.10); treat these as hints, not causes."
        chunks.append(c.done())

    lv = pd.read_csv(DASH / "success_feature_levels.csv")
    for feat, grp in lv.groupby("feature"):
        c = Card("model", f"levels:{norm(feat)}", f"Average rating and popularity by {feat.replace('_', ' ')}", "model_outputs/dashboard/success_feature_levels.csv")
        lvls = []
        for _, r in grp.iterrows():
            lvl = CATEGORY.get(str(r["level"]), str(r["level"]))
            lvls.append(f"{lvl}: {c.put(norm(lvl) + '.n', r['listings'], fmt_int(r['listings']))} listings, rating percentile {c.put(norm(lvl) + '.rating', r['avg_rating_percentile'], fmt_num(r['avg_rating_percentile']))}, popularity percentile {c.put(norm(lvl) + '.pop', r['avg_popularity_percentile'], fmt_num(r['avg_popularity_percentile']))}")
        c.add(f"Plain averages by {feat.replace('_', ' ')} (50 = middle of its store): " + "; ".join(lvls) + ".")
        c.caveat = "Plain averages, not predictions; design features are keywords read from store descriptions."
        chunks.append(c.done())

    sv = pd.read_csv(DASH / "stars_vs_text.csv").set_index("sentiment")
    c = Card("model", "stars_vs_text", "How often stars and review text disagree", "model_outputs/dashboard/stars_vs_text.csv")
    for star in sv.index:
        row = sv.loc[star]
        tot = row.sum()
        c.add(f"Reviews whose stars say {star}: the text model reads " + ", ".join(
            f"{c.put(f'{star}.{t}', row[t] / tot, fmt_pct(row[t] / tot))} as {t}" for t in sv.columns) + f" (of {c.put(f'{star}.total', tot, fmt_int(tot))}).")
    chunks.append(c.done())
    return chunks


def md_rows(lines):
    """Markdown table lines -> 'Header: value; ...' sentences."""
    rows = [l.strip().strip("|").split("|") for l in lines if l.strip().startswith("|")]
    rows = [[x.strip() for x in r] for r in rows if not all(re.fullmatch(r":?-+:?", x.strip()) for x in r)]
    if not rows:
        return []
    head, body = rows[0], rows[1:]
    out = []
    for r in body:
        cells = [f"{h}: {v}" if h else v for h, v in zip(head, r) if v]
        out.append("; ".join(cells) + ".")
    return out


def build_docs():
    chunks = []
    for path, ref in ((ROOT / "data" / "README.md", "data/README.md"), (ROOT / "hpc" / "README.md", "hpc/README.md")):
        text = path.read_text(encoding="utf-8")
        h1, section, buf = "", "", []
        sections = []
        for line in text.splitlines():
            if line.startswith("# "):
                h1 = line[2:].strip()
                continue
            if line.startswith("## "):
                sections.append((section, buf))
                section, buf = line[3:].strip(), []
                continue
            buf.append(line)
        sections.append((section, buf))
        for name, lines in sections:
            units, table = [], []
            for line in lines + [""]:
                if line.strip().startswith("|"):
                    table.append(line)
                    continue
                if table:
                    units += md_rows(table)
                    table = []
                s = line.strip()
                if s:
                    units.append(re.sub(r"^[-*] ", "", s))
            # pack units into ~200-word pieces
            pieces, cur, words = [], [], 0
            for u in units:
                w = len(u.split())
                if cur and words + w > 200:
                    pieces.append(cur)
                    cur, words = [], 0
                cur.append(u)
                words += w
            if cur:
                pieces.append(cur)
            for j, p in enumerate(pieces):
                title = f"{h1} › {name}" if name else h1
                c = Card("doc", f"{norm(ref)}:{norm(name) or 'intro'}:{j}", title, f"{ref} · {name or 'intro'}")
                body = " ".join(p).replace("`", "").replace("**", "")
                c.add(body)
                chunks.append(c.done())
    return chunks


def split_review(text):
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= REVIEW_PIECE_CHARS:
        return [text]
    sents = re.split(r"(?<=[.!?])\s+", text)
    pieces, cur = [], ""
    for s in sents:
        if cur and len(cur) + len(s) + 1 > REVIEW_PIECE_CHARS:
            pieces.append(cur)
            cur = ""
        cur = (cur + " " + s).strip()
    if cur:
        pieces.append(cur)
    first = pieces[0][:REVIEW_PIECE_CHARS]
    return [first + " …" if len(pieces) > 1 or len(pieces[0]) > REVIEW_PIECE_CHARS else first]


def build_reviews(title_entity_by_id):
    cols = ["platform", "store_id", "title", "stars", "recommended", "text", "date", "helpful_votes", "country", "hours_played"]
    r = pd.read_csv(PROC / "reviews.csv", usecols=cols, low_memory=False)
    s = pd.read_csv(OUT / "review_sentiment.csv.gz", usecols=["row", "model_sentiment"])
    r["model_sentiment"] = s.set_index("row").model_sentiment.reindex(range(len(r))).values
    r["text"] = r.text.fillna("").astype(str)
    r = r[r.text.str.len() >= REVIEW_MIN_CHARS]
    r = r.drop_duplicates(["store_id", "text"])
    r["helpful_votes"] = pd.to_numeric(r.helpful_votes, errors="coerce").fillna(0)
    r = r.sort_values(["helpful_votes", "date"], ascending=[False, False])
    quota = {"positive": 13, "negative": 13, "neutral": 6}
    picked = []
    for _, grp in r.groupby(["platform", "store_id"]):
        take = []
        for lab, q in quota.items():
            take.append(grp[grp.model_sentiment == lab].head(q))
        t = pd.concat(take)
        if len(t) < REVIEWS_PER_GAME:   # top up from whatever is left
            t = pd.concat([t, grp.drop(t.index).head(REVIEWS_PER_GAME - len(t))])
        picked.append(t.head(REVIEWS_PER_GAME))
    picked = pd.concat(picked)
    chunks = []
    for idx, row in picked.iterrows():
        g = {k: val(v) for k, v in row.items()}
        store = STORE.get(g["platform"], g["platform"])
        for j, piece in enumerate(split_review(g["text"])):
            c = Card("review", f"{idx}" + (f".{j}" if j else ""), f"{g['title']} · {store}", f"reviews.csv · {g['store_id']}")
            ek = title_entity_by_id.get(str(g["store_id"]))
            if ek:
                c.entities.append(ek)
            head = []
            if g.get("stars") is not None:
                head.append(c.put("stars", int(g["stars"]), f"{int(g['stars'])}-star"))
            elif g.get("recommended") is not None:
                head.append("recommending" if str(g["recommended"]).lower() in ("true", "1") else "not recommending")
            head.append(f"{store} review")
            if g.get("country"):
                head.append(f"({COUNTRY.get(g['country'], g['country'])})")
            meta = []
            if g.get("date"):
                meta.append(str(g["date"])[:10])
            if g.get("helpful_votes"):
                meta.append(c.put("helpful_votes", g["helpful_votes"], fmt_int(g["helpful_votes"])) + " helpful votes")
            if g.get("hours_played") is not None:
                meta.append(c.put("hours_played", g["hours_played"], fmt_num(g["hours_played"])) + " hours played")
            meta.append(f"model: {g.get('model_sentiment') or 'unknown'}")
            c.add(" ".join(head) + " (" + ", ".join(meta) + "):")
            c.add(f"\"{piece}\"")
            c.caveat = "A single player's opinion, not a measurement."
            chunks.append(c.done())
    return chunks


# chunks ship as arrays in this field order (saves repeating the keys ~12k times)
FIELDS = ["id", "kind", "title", "text", "ref", "entities", "caveat"]


# ---------- checks ----------

NUM_RE = re.compile(r"\d[\d,]*(?:\.\d+)?")


def numbers_in(text):
    return {float(m.replace(",", "")) for m in NUM_RE.findall(text)}


def check(chunks):
    nums_bad = 0
    for ch in chunks:
        generated = ch["text"].split("\"")[0] if ch["kind"] in ("review", "game") else ch["text"]
        assert "nan" not in re.findall(r"[a-z]+", generated.lower()), f"nan in {ch['id']}"
        have = numbers_in(ch["text"])
        for k, v in ch["facts"].items():
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                continue
            ok = any(abs(h - x) <= max(0.051, abs(x) * 0.0006) for h in have
                     for x in (v, v * 100, round(v), round(v * 100, 1), round(v, 2), round(v * 100, 2)))
            if not ok:
                nums_bad += 1
                if nums_bad <= 5:
                    print("  fact not in text:", ch["id"], k, v)
    assert nums_bad == 0, f"{nums_bad} facts are not written in their chunk text"


def main():
    games = pd.read_csv(PROC / "games.csv", low_memory=False)
    by_id = {}

    def title_entity(g):
        return entity("game", g["title"], game_aliases(g["title"]))

    for _, r in games.iterrows():
        by_id[str(r["store_id"])] = title_entity({"title": r["title"]})

    chunks = []
    chunks += build_games(games, title_entity)
    chunks += build_catalogue(pd.read_csv(PROC / "catalogue_50_enriched.csv"))
    chunks += build_figures(pd.read_csv(PROC / "published_figures.csv"))
    chunks += build_themes(pd.read_csv(DASH / "themes.csv"))
    chunks += build_game_themes(pd.read_csv(DASH / "theme_by_game.csv"), pd.read_csv(DASH / "game_sentiment.csv"), by_id)
    chunks += build_group_themes(pd.read_csv(DASH / "theme_by_category.csv"), "ball_game_category", "category", "category",
                                 lambda k: CATEGORY.get(k, k), "theme_by_category.csv")
    chunks += build_group_themes(pd.read_csv(DASH / "theme_by_platform.csv"), "platform", "store", "store",
                                 lambda k: STORE.get(k, k), "theme_by_platform.csv")
    chunks += build_group_themes(pd.read_csv(DASH / "theme_by_year.csv"), "year", "review year", "year",
                                 lambda k: str(int(k)), "theme_by_year.csv")
    chunks += build_group_themes(pd.read_csv(DASH / "theme_by_country.csv"), "country", "country", "country",
                                 lambda k: COUNTRY.get(k, k), "theme_by_country.csv")
    chunks += build_countries(pd.read_csv(PROC / "country_ratings.csv"), by_id)
    chunks += build_languages(pd.read_csv(PROC / "play_language_activity.csv"), by_id)
    chunks += build_trends(pd.read_csv(PROC / "search_interest.csv"))
    chunks += build_other_titles(pd.read_csv(PROC / "other_titles.csv"))
    chunks += build_models()
    chunks += build_docs()
    chunks += build_reviews(by_id)

    for name in CATEGORY.values():
        entity("category", name)
    for s in STORE.values():
        entity("store", s, {"android" if s == "Google Play" else "ios" if s == "App Store" else "pc", s})
    for code, name in COUNTRY.items():
        entity("country", name, DEMONYM.get(code, set()) | ({"uk", "britain", "british"} if code == "gb" else {"usa", "america", "american"} if code == "us" else set()))

    ids = [c["id"] for c in chunks]
    assert len(ids) == len(set(ids)), "duplicate chunk ids"
    check(chunks)

    caveats = []
    for c in chunks:
        if c["caveat"] is None:
            del c["caveat"]
            continue
        if c["caveat"] not in caveats:
            caveats.append(c["caveat"])
        c["caveat"] = caveats.index(c["caveat"])
        if not c["facts"]:
            del c["facts"]
    for c in chunks:   # facts were only needed for check(); the page reads numbers from the text
        c.pop("facts", None)

    used = {e for c in chunks for e in c["entities"]}
    ents = {k: {"name": v["name"], "type": v["type"], "aliases": sorted(v["aliases"])}
            for k, v in ENTITIES.items() if k in used and v["aliases"]}
    counts = pd.Series([c["kind"] for c in chunks]).value_counts().to_dict()
    out = {"meta": {"built": date.today().isoformat(), "chunks": len(chunks), "counts": counts, "caveats": caveats},
           "fields": FIELDS, "chunks": [[c.get(f) for f in FIELDS] for c in chunks], "entities": ents}
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(out, ensure_ascii=False, separators=(",", ":"), default=lambda o: o.item() if hasattr(o, "item") else str(o))
    TARGET.write_text(data, encoding="utf-8")
    size = len(data.encode("utf-8"))
    print(f"{len(chunks):,} chunks, {len(ents):,} entities, {size / 1e6:.2f} MB -> {TARGET.relative_to(ROOT)}")
    for k, v in counts.items():
        print(f"  {k:13s} {v:,}")
    assert size <= MAX_BYTES, f"index is {size / 1e6:.2f} MB, over the {MAX_BYTES / 1e6:.1f} MB limit"


if __name__ == "__main__":
    main()
