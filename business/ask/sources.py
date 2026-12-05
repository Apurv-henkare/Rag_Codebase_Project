"""Where a search card's data comes from: the file and the exact rows, read from disk now (never from the index).

Every card in dashboard/src/rag/index.json has a ref such as "games.csv · App Store (iOS) · 1345968745".
rows_for(card) finds that file and the rows the card was built from, and returns the values exactly as the
file writes them. It then checks the card against them: every number the card states is looked for in those
rows, so a card that no longer matches its file is reported (built from an older version of the data, or a
number worked out from several rows, such as a sum).
"""

import csv
import io
import json
import re
import sys
from pathlib import Path

import pandas as pd

BUSINESS = Path(__file__).resolve().parent.parent
DATA = BUSINESS / "data"
PROC = DATA / "processed"
OUT = DATA / "model_outputs"
DASH = OUT / "dashboard"

MAX_ROWS = 12          # rows shown per card; the total is always given
MAX_CELL = 300         # characters per value shown (long review or description text is cut, and says so)
PLATFORM = {"Google Play": "Google Play (Android)", "App Store": "App Store (iOS)", "Steam": "Steam (PC)"}
GROUP_COLUMN = {"theme_by_category.csv": "ball_game_category", "theme_by_platform.csv": "platform",
                "theme_by_year.csv": "year", "theme_by_country.csv": "country"}
# the file each card kind is built from (scripts/rag_index.py), when the ref names it differently
BUILT_FROM = {"catalogue": PROC / "catalogue_50_enriched.csv"}

_tables = {}


def table(path):
    """A CSV as written: every value a string, blanks as ""."""
    if path not in _tables:
        _tables[path] = pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8-sig")
    return _tables[path]


def find_file(name):
    """'games.csv' or 'model_outputs/dashboard/themes.csv' -> the file under business/data (or business/)."""
    for base in (PROC, DASH, OUT, DATA, BUSINESS):
        path = base / name
        if path.is_file():
            return path
    return None


def same(a, b):
    """'2019.0' and '2019' are the same key; otherwise exact text."""
    if a == b:
        return True
    try:
        return float(a) == float(b)
    except (TypeError, ValueError):
        return False


def where_equal(df, **cols):
    mask = pd.Series(True, index=df.index)
    for col, value in cols.items():
        mask &= df[col].map(lambda v: same(v, value))
    return df[mask]


def shown(df, limit=MAX_ROWS):
    rows = []
    for i, r in df.head(limit).iterrows():
        values = {}
        for col, v in r.items():
            if v == "":
                continue
            values[col] = v if len(v) <= MAX_CELL else v[:MAX_CELL].rstrip() + f"… ({len(v):,} characters)"
        rows.append({"row": int(i) + 1, "values": values})
    return rows


def sort_numeric(df, col, ascending=False):
    return df.assign(_n=pd.to_numeric(df[col], errors="coerce")).sort_values("_n", ascending=ascending).drop(columns="_n")


CHECKPOINT = 2000      # reviews.csv: the byte offset of every 2000th row is kept, so one row is found fast
OFFSETS = Path(__file__).resolve().parent / ".cache" / "review_offsets.json"


def row_offsets(path):
    """Byte offsets of data rows 0, 2000, 4000… in a CSV, built in one pass and kept until the file changes.
    A row ends at a line end outside quotes (CSV doubles a quote inside a field, so counting quotes is enough)."""
    stat = path.stat()
    stamp = [path.name, stat.st_size, stat.st_mtime_ns]
    try:
        kept = json.loads(OFFSETS.read_text(encoding="utf-8"))
        if kept["stamp"] == stamp:
            return kept["offsets"]
    except (OSError, ValueError, KeyError):
        pass
    offsets, row, inside = [], -1, False
    with open(path, "rb") as f:
        pos = 0
        for line in f:
            if not inside:
                if row >= 0 and row % CHECKPOINT == 0:
                    offsets.append(pos)
                row += 1
            if line.count(b'"') % 2:
                inside = not inside
            pos += len(line)
    OFFSETS.parent.mkdir(exist_ok=True)
    OFFSETS.write_text(json.dumps({"stamp": stamp, "offsets": offsets}), encoding="utf-8")
    return offsets


def review_row(path, index):
    """One data row of the big reviews.csv (235 MB): jump to the nearest kept offset, then read forward."""
    csv.field_size_limit(min(sys.maxsize, 2 ** 31 - 1))
    with open(path, encoding="utf-8-sig", newline="") as f:
        header = next(csv.reader(f))
    offsets = row_offsets(path)
    start = index // CHECKPOINT
    if start >= len(offsets):
        return pd.DataFrame(columns=header)
    with open(path, "rb") as raw:
        raw.seek(offsets[start])
        reader = csv.reader(io.TextIOWrapper(raw, encoding="utf-8", newline=""))
        for i, row in enumerate(reader, start=start * CHECKPOINT):
            if i == index:
                return pd.DataFrame([row], columns=header, index=[index])
    return pd.DataFrame(columns=header)


def lookup(card):
    """(path, rows DataFrame, how they were picked) for one card. Raises LookupError(code)."""
    kind, cid, ref = card["kind"], card["id"], card.get("ref") or ""
    file_name, _, rest = (part.strip() for part in ref.partition("·"))
    key = cid.split(":", 1)[1] if ":" in cid else cid
    path = BUILT_FROM.get(kind) or find_file(file_name)
    if path is None:
        raise LookupError("file_missing")

    if kind == "game":
        platform, _, store_id = (p.strip() for p in rest.partition("·"))
        return path, where_equal(table(path), platform=platform, store_id=store_id), f"platform = {platform}, store_id = {store_id}"
    if kind == "catalogue":
        return path, where_equal(table(path), game_id=rest), f"game_id = {rest}"
    if kind in ("figure", "title"):
        n = int(rest.replace("row", "").strip())
        return path, table(path).iloc[n - 1:n], f"row {n}"
    if kind == "theme":
        df = table(path)
        if key.startswith("ranked:"):
            col = {"complaints": "negative", "praise": "positive", "mentions": "mentions"}[key.split(":", 1)[1]]
            specific = df[df.theme_group != "General reaction"]
            return path, sort_numeric(specific, col).head(10), f"the 10 themes with the most {col} (general reactions left out)"
        return path, where_equal(df, theme=rest), f"theme = {rest}"
    if kind == "game_themes":
        store, _, store_id = key.partition(":")
        df = where_equal(table(path), platform=PLATFORM.get(store, store), store_id=store_id)
        df = df[df.theme_group != "General reaction"]
        return path, sort_numeric(df, "mentions"), f"platform = {PLATFORM.get(store, store)}, store_id = {store_id} (general reactions left out)"
    if kind == "group_themes":
        col = GROUP_COLUMN[path.name]
        df = where_equal(table(path), **{col: rest})
        df = df[df.theme_group != "General reaction"]
        return path, sort_numeric(df, "mentions"), f"{col} = {rest} (general reactions left out)"
    if kind == "country":
        if rest.startswith("country "):
            code = rest.split(" ", 1)[1]
            return path, sort_numeric(where_equal(table(path), country=code), "rating_count"), f"country = {code}"
        return path, sort_numeric(where_equal(table(path), store_id=rest), "rating_count"), f"store_id = {rest}"
    if kind == "language":
        return path, sort_numeric(where_equal(table(path), store_id=rest), "reviews_per_day"), f"store_id = {rest}"
    if kind == "trend":
        return path, sort_numeric(where_equal(table(path), term=rest), "interest"), f"term = {rest} (highest interest first)"
    if kind == "model":
        if path.suffix == ".json":
            flat = flatten(json.loads(path.read_text(encoding="utf-8")))
            return path, pd.DataFrame([flat]), "the whole file"
        df = table(path)
        if key.startswith("importance:"):
            target = key.split(":", 1)[1]
            df = df[df.target.map(lambda t: norm(t) == target)]
            return path, sort_numeric(df, "importance_r2_drop"), f"target = {target}"
        if key.startswith("levels:"):
            feature = key.split(":", 1)[1]
            return path, df[df.feature.map(lambda t: norm(t) == feature)], f"feature = {feature}"
        return path, df, "the whole file"
    if kind == "doc":
        return path, doc_section(path, rest), f"section {rest}"
    if kind == "review":
        index = int(key.split(".")[0])
        return path, review_row(path, index), f"row {index + 1}"
    raise LookupError("unsupported")


def doc_section(path, name):
    """The lines of one '## name' section of a README ('intro' = before the first ##), one row per paragraph."""
    section, parts, buf = "intro", {}, []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            parts[section] = buf
            section, buf = line[3:].strip(), []
        elif not line.startswith("# "):
            buf.append(line)
    parts[section] = buf
    paragraphs = [p.strip() for p in "\n".join(parts.get(name, [])).split("\n\n") if p.strip()]
    return pd.DataFrame({"text": paragraphs})


def flatten(obj, prefix=""):
    out = {}
    for k, v in obj.items():
        name = f"{prefix}{k}"
        if isinstance(v, dict):
            out.update(flatten(v, name + "."))
        else:
            out[name] = v if isinstance(v, str) else json.dumps(v)
    return out


def norm(s):
    s = re.sub(r"[’'`]", "", str(s).lower())
    return re.sub(r"[^0-9a-zÀ-ɏ]+", " ", s).strip()


# ---------- does the card still match its rows? ----------

NUMBER = re.compile(r"(?<![\w.-])\$?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(%?)")


def card_numbers(card):
    """The numbers a card states in its own words (quoted review or store text left out)."""
    text = re.sub(r"\"[^\"]*\"", " ", card.get("text") or "")
    text = re.sub(r"Store description starts:.*$", " ", text, flags=re.S)
    text = re.sub(r"https?://\S+", " ", text)
    text = re.sub(r"\bout of (5|100)\b", " ", text)  # scales, not values
    found = []
    for m in NUMBER.finditer(text):
        whole, frac, pct = m.group(1), m.group(2) or "", m.group(3)
        found.append((m.group(0), float(whole.replace(",", "") + frac), len(frac) - 1 if frac else 0, bool(pct)))
    return found


def cell_numbers(df):
    values = []
    for v in df.astype(str).values.ravel():
        for m in re.finditer(r"(?<![\w.])-?\d+(?:\.\d+)?(?:[eE]-?\d+)?|(?<=\d-)\d+", v.replace(",", "")):
            try:
                values.append(float(m.group(0)))
            except ValueError:
                pass
    return values


def check_numbers(card, df):
    """{"checked", "found", "missing": [...]}: card numbers that some value in the rows gives when rounded."""
    cells = cell_numbers(df)
    missing, found = [], 0
    stated = card_numbers(card)
    for raw, x, places, pct in stated:
        ok = any(round(v, places) == x or round(v * 100, places) == x or (pct and round(v, places) == x) for v in cells)
        if not ok and places == 0:   # "1.5 million"-style text isn't used; whole numbers may be rounded from floats
            ok = any(abs(v - x) < 0.5 for v in cells)
        if ok:
            found += 1
        else:
            missing.append(raw)
    return {"checked": len(stated), "found": found, "missing": missing[:10]}


def rows_for(card):
    """What the page shows for one card: file, how the rows were picked, the rows, and the number check."""
    base = {"id": card.get("id"), "title": card.get("title"), "ref": card.get("ref")}
    try:
        path, df, picked = lookup(card)
    except LookupError as e:
        return {**base, "error": str(e)}
    except (OSError, ValueError, KeyError, IndexError) as e:
        return {**base, "error": "unreadable", "detail": str(e)[:200]}
    rel = path.relative_to(BUSINESS).as_posix() if path.is_relative_to(BUSINESS) else path.name
    if df.empty:
        return {**base, "file": rel, "picked": picked, "total": 0, "rows": [], "error": "no_rows"}
    return {**base, "file": rel, "picked": picked, "total": int(len(df)), "rows": shown(df),
            "numbers": check_numbers(card, df)}
