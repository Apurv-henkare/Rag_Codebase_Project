// Investors page: two range sliders (cost, time) filter a list of real games.
// Data: investors/data/games.json. Every piece of text from the data is set with
// textContent, never as HTML, because player comments come from the web.
(() => {
  "use strict";

  const COST_MIN = 6_000;
  const COST_MAX = 10_000_000;
  const STEPS = 1000; // the cost slider runs 0..1000 on a log scale

  const $ = (id) => document.getElementById(id);
  const ui = {
    costMin: $("cost-min"), costMax: $("cost-max"), costValue: $("cost-value"),
    timeMin: $("time-min"), timeMax: $("time-max"), timeValue: $("time-value"),
    count: $("sum-count"), revenue: $("sum-revenue"), rating: $("sum-rating"), genres: $("sum-genres"),
    sort: $("sort"), list: $("games"), status: $("status"), notes: $("notes"), card: $("game-card"),
  };

  // ----- numbers and words -----
  const logMin = Math.log10(COST_MIN);
  const logMax = Math.log10(COST_MAX);
  function stepToCost(step) {
    const raw = 10 ** (logMin + (step / STEPS) * (logMax - logMin));
    const unit = raw < 100_000 ? 1_000 : raw < 1_000_000 ? 10_000 : 100_000;
    return Math.min(COST_MAX, Math.max(COST_MIN, Math.round(raw / unit) * unit));
  }

  function money(n) {
    if (n >= 1_000_000) return "$" + trim(n / 1_000_000, n >= 10_000_000 ? 0 : 1) + "M";
    if (n >= 1_000) return "$" + trim(n / 1_000, 0) + "k";
    return "$" + Math.round(n);
  }
  function trim(x, digits) {
    return x.toFixed(digits).replace(/\.0$/, "");
  }
  function moneyRange(lo, hi) {
    if (lo == null) return "Not published";
    if (lo === hi) return money(lo);
    const a = money(lo), b = money(hi);
    return a.endsWith("M") && b.endsWith("M") ? a.slice(0, -1) + "–" + b.slice(1) : a + "–" + b;
  }
  function months(m) {
    if (m < 24) return m + " months";
    return trim(m / 12, 1) + " years";
  }
  function median(values) {
    const v = values.filter((x) => x != null).sort((a, b) => a - b);
    if (!v.length) return null;
    const mid = v.length >> 1;
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  }
  const revenueMid = (g) => (g.revenue.low == null ? null : (g.revenue.low + g.revenue.high) / 2);
  const REVENUE_KIND = { stated: "developer figure", copies: "estimate", owners: "rough estimate" };

  // ----- sliders -----
  function pair(minEl, maxEl, moved) {
    const lo = Number(minEl.value), hi = Number(maxEl.value);
    if (lo > hi) (moved === minEl ? minEl : maxEl).value = moved === minEl ? hi : lo;
    const span = Number(minEl.max) - Number(minEl.min);
    const track = minEl.parentElement;
    track.style.setProperty("--lo", ((minEl.value - minEl.min) / span) * 100 + "%");
    track.style.setProperty("--hi", ((maxEl.value - minEl.min) / span) * 100 + "%");
  }

  function readRanges() {
    const cost = [stepToCost(Number(ui.costMin.value)), stepToCost(Number(ui.costMax.value))];
    const time = [Number(ui.timeMin.value), Number(ui.timeMax.value)];
    ui.costValue.textContent = money(cost[0]) + " – " + money(cost[1]);
    ui.timeValue.textContent = months(time[0]) + " – " + months(time[1]);
    ui.costMin.setAttribute("aria-valuetext", money(cost[0]));
    ui.costMax.setAttribute("aria-valuetext", money(cost[1]));
    ui.timeMin.setAttribute("aria-valuetext", months(time[0]));
    ui.timeMax.setAttribute("aria-valuetext", months(time[1]));
    return { cost, time };
  }

  // ----- drawing -----
  let games = [];

  function update() {
    const { cost, time } = readRanges();
    const hits = games.filter((g) => g.cost_usd >= cost[0] && g.cost_usd <= cost[1]
      && g.dev_months >= time[0] && g.dev_months <= time[1]);

    ui.count.textContent = hits.length + " of " + games.length;
    const rev = median(hits.map(revenueMid));
    ui.revenue.textContent = rev == null ? "–" : money(rev);
    const rating = median(hits.map((g) => g.reviews.pct_positive));
    ui.rating.textContent = rating == null ? "–" : Math.round(rating) + "%";

    const byGenre = {};
    hits.forEach((g) => { byGenre[g.genre] = (byGenre[g.genre] || 0) + 1; });
    ui.genres.replaceChildren(...Object.entries(byGenre).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, n]) => {
        const chip = document.createElement("span");
        chip.className = "genre-chip";
        const b = document.createElement("b");
        b.textContent = n;
        chip.append(name, b);
        return chip;
      }));
    if (!hits.length) ui.genres.textContent = "None in this range";

    const order = {
      cost: (a, b) => a.cost_usd - b.cost_usd,
      time: (a, b) => a.dev_months - b.dev_months,
      revenue: (a, b) => (revenueMid(b) ?? -1) - (revenueMid(a) ?? -1),
      rating: (a, b) => b.reviews.pct_positive - a.reviews.pct_positive,
    }[ui.sort.value];
    ui.list.replaceChildren(...hits.slice().sort(order).map(card));
    showStatus(hits.length ? "" : "No games in this range yet. Widen either slider to see more.");
  }

  function card(g) {
    const li = ui.card.content.firstElementChild.cloneNode(true);
    const q = (sel) => li.querySelector(sel);

    const img = q(".game-img");
    if (g.image) {
      img.src = g.image;
      img.addEventListener("error", () => img.remove(), { once: true });
    } else img.remove();

    q("h3").textContent = g.title;
    q(".game-meta").textContent = g.year + " · " + g.developer;
    q(".tag-genre").textContent = g.genre;
    q(".tag-style").textContent = g.style;

    q(".v-cost").textContent = money(g.cost_usd);
    q(".n-cost").textContent = g.cost_basis + (g.cost_note ? ". " + g.cost_note : "");
    q(".v-time").textContent = months(g.dev_months);
    q(".n-time").textContent = g.time_note;

    const vRev = q(".v-rev");
    vRev.textContent = moneyRange(g.revenue.low, g.revenue.high);
    const kind = document.createElement("span");
    kind.className = "est";
    kind.textContent = REVENUE_KIND[g.revenue.basis] || "";
    if (g.revenue.low != null) vRev.append(kind); // no label on "Not published"
    q(".n-rev").textContent = g.revenue.note;

    const pct = g.reviews.pct_positive;
    q(".v-rating").textContent = pct + "% positive";
    q(".n-rating").textContent = g.reviews.positive.toLocaleString("en-US") + " of " + g.reviews.total.toLocaleString("en-US") + " Steam reviews";
    const meter = q(".meter");
    meter.firstElementChild.style.width = pct + "%";
    meter.classList.add(pct >= 80 ? "high" : pct >= 65 ? "mid" : "low");
    meter.setAttribute("aria-hidden", "true");

    fillSaid(q(".said-pos ul"), g.comments.positive);
    fillSaid(q(".said-neg ul"), g.comments.negative);

    const src = q(".game-sources");
    src.append("Sources: ");
    [...g.sources, { label: "Steam page", url: g.steam_url }].forEach((s, i) => {
      if (i) src.append(" · ");
      const a = document.createElement("a");
      a.href = s.url;
      a.textContent = s.label;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      src.append(a);
    });
    return li;
  }

  function fillSaid(ul, comments) {
    if (!comments.length) {
      const li = document.createElement("li");
      li.className = "none";
      li.textContent = "No comments collected for this game yet.";
      ul.append(li);
      return;
    }
    comments.forEach((text) => {
      const li = document.createElement("li");
      li.textContent = "“" + text + "”";
      ul.append(li);
    });
  }

  function showStatus(text, html) {
    ui.status.hidden = !text && !html;
    if (html) ui.status.replaceChildren(...html);
    else ui.status.textContent = text;
  }

  // ----- start -----
  [[ui.costMin, ui.costMax], [ui.timeMin, ui.timeMax]].forEach(([lo, hi]) => {
    [lo, hi].forEach((el) => el.addEventListener("input", () => { pair(lo, hi, el); update(); }));
    pair(lo, hi, lo);
  });
  ui.sort.addEventListener("change", update);
  readRanges();

  fetch("investors/data/games.json", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((doc) => {
      games = doc.games;
      ui.notes.replaceChildren(...Object.values(doc.notes).map((t) => {
        const li = document.createElement("li");
        li.textContent = t;
        return li;
      }));
      update();
    })
    .catch(() => {
      const code = document.createElement("code");
      code.textContent = "python gamestudio/server/serve.py";
      showStatus("", ["The game list could not be loaded. Open this page through the GameStudio server: run ", code, ", then go to localhost:8000/investors.html"]);
    });
})();
