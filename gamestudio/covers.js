/* GameStudio cover wall: one small flat scene per genre, drawn as SVG in a 120 x 160 box. */
(function (root) {
  "use strict";

  const f = (n) => Math.round(n * 10) / 10;
  const R = (x, y, w, h, fill, rx = 0, extra = "") =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${rx ? ` rx="${rx}"` : ""} fill="${fill}"${extra}/>`;
  const C = (cx, cy, r, fill, extra = "") => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${fill}"${extra}/>`;
  const E = (cx, cy, rx, ry, fill, extra = "") =>
    `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}"${extra}/>`;
  const P = (points, fill, extra = "") => `<polygon points="${points}" fill="${fill}"${extra}/>`;
  const D = (d, fill, extra = "") => `<path d="${d}" fill="${fill}"${extra}/>`;
  const S = (d, stroke, width, extra = "") =>
    `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
  const op = (o) => ` opacity="${o}"`;
  const BG = (fill) => R(0, 0, 120, 160, fill);

  function rng(seed) {
    let t = seed >>> 0;
    return () => {
      t = (t + 0x6d2b79f5) >>> 0;
      let x = Math.imul(t ^ (t >>> 15), 1 | t);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  const heart = (cx, cy, s) =>
    `M${f(cx)} ${f(cy + s)}C${f(cx - s * 1.6)} ${f(cy - s * 0.2)} ${f(cx - s * 0.6)} ${f(cy - s * 1.4)} ${f(cx)} ${f(cy - s * 0.4)}` +
    `C${f(cx + s * 0.6)} ${f(cy - s * 1.4)} ${f(cx + s * 1.6)} ${f(cy - s * 0.2)} ${f(cx)} ${f(cy + s)}Z`;

  const hex = (x, y, r) =>
    [0, 60, 120, 180, 240, 300]
      .map((a) => `${f(x + r * Math.cos((a * Math.PI) / 180))},${f(y + r * Math.sin((a * Math.PI) / 180))}`)
      .join(" ");

  const PAPER = "#f4efe4";

  const GENRES = [
    {
      id: "racing",
      label: "Racing",
      palettes: [
        { sky: "#e8b46c", ground: "#6b7f3e", a: "#d4503f", b: "#ffd067", ink: "#2c2e34" },
        { sky: "#203553", ground: "#2c3a2c", a: "#e7e1d2", b: "#ff6a48", ink: "#16181d" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + C(94, 34, 12, p.b, op(0.85));
        s += P("0,80 28,64 56,74 86,60 120,76 120,160 0,160", p.ground);
        s += P("6,160 114,160 64,76 56,76", p.ink);
        s += S("M56 76L6 160M64 76L114 160", PAPER, 1.2, op(0.55));
        [0.1, 0.27, 0.5, 0.78].forEach((t) => {
          const y = 76 + t * 84, w = 1 + t * 5, h = 2 + t * 11;
          s += R(60 - w / 2, y, w, h, PAPER, 0, op(0.8));
        });
        s += E(60, 147, 27, 3, "#000", op(0.3));
        s += R(46, 108, 28, 14, p.a, 4) + R(49, 110, 22, 8, p.ink, 2, op(0.85));
        s += R(40, 118, 40, 22, p.a, 5);
        s += R(43, 124, 9, 4, p.b, 1) + R(68, 124, 9, 4, p.b, 1);
        s += R(37, 134, 8, 11, "#141414", 2) + R(75, 134, 8, 11, "#141414", 2);
        return s;
      },
    },
    {
      id: "puzzle",
      label: "Puzzle",
      palettes: [
        { sky: "#161a2a", ground: "#22283d", a: "#f2a541", b: "#4fb3bf", ink: "#e8615a" },
        { sky: "#1f1a17", ground: "#2e2722", a: "#9bc46d", b: "#f0c75e", ink: "#5fa8e8" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + R(22, 8, 76, 150, p.ground, 3);
        const cell = (col, row, fill) => R(24 + col * 12 + 1, 144 - row * 12 + 1, 10, 10, fill, 2);
        const stack = [
          ["a", "a", "b", "b", "b", null],
          ["a", "c", "c", "b", null, "a"],
          [null, "c", "c", null, null, "a"],
          [null, null, null, null, null, "a"],
        ];
        const col = { a: p.a, b: p.b, c: p.ink };
        stack.forEach((row, r) => row.forEach((k, c) => k && (s += cell(c, r, col[k]))));
        [[2, 7], [3, 7], [4, 7], [3, 6]].forEach(([c, r]) => (s += cell(c, r, p.ink)));
        [[2, 1], [3, 1], [4, 1], [3, 0]].forEach(([c, r]) =>
          (s += R(24 + c * 12 + 1.5, 144 - (r + 2) * 12 + 1.5, 9, 9, "none", 2, ` stroke="${p.ink}" stroke-width="1"${op(0.45)}`)));
        return s;
      },
    },
    {
      id: "golf",
      label: "Golf",
      palettes: [
        { sky: "#bfdbe6", ground: "#6fa04b", a: "#8cc35c", b: "#e5483d", ink: "#2f3a2a" },
        { sky: "#f0c99a", ground: "#5d8a44", a: "#7db356", b: "#f3f0e6", ink: "#2a2f25" },
      ],
      draw: (p) => {
        let s = BG(p.sky);
        for (let i = 0; i < 8; i++) s += C(6 + i * 16, 78 - (i % 3) * 3, 11, p.ink, op(0.55));
        s += D("M0 86Q40 70 80 84T120 80V160H0Z", p.ground);
        s += E(72, 106, 38, 12, p.a);
        s += E(28, 130, 18, 6, "#e7d5a5");
        s += E(78, 106, 3, 1.2, "#1a1a1a") + S("M78 106V64", p.ink, 1.5);
        s += P("78,64 99,70 78,76", p.b);
        s += E(42, 149, 5, 1.5, "#000", op(0.25)) + C(42, 146, 3.6, "#fbfbf7");
        return s;
      },
    },
    {
      id: "rpg",
      label: "Fantasy RPG",
      palettes: [
        { sky: "#2b3a5c", ground: "#3e5a46", a: "#f2e6c4", b: "#ffbf57", ink: "#191d2b" },
        { sky: "#e7a984", ground: "#6f6a52", a: "#fff4dc", b: "#ffe08a", ink: "#3b2a2a" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + C(90, 30, 10, p.a, op(0.9));
        s += P("0,98 22,64 40,86 62,50 86,82 104,60 120,76 120,160 0,160", p.ground, op(0.55));
        s += D("M0 122Q60 90 120 120V160H0Z", p.ground);
        s += S("M60 160Q44 140 58 124T62 108", p.a, 3, op(0.35));
        s += R(42, 82, 36, 26, p.ink) + R(36, 70, 10, 38, p.ink) + R(74, 70, 10, 38, p.ink) + R(54, 62, 12, 22, p.ink);
        s += P("35,71 41,57 47,71", p.ink) + P("73,71 79,57 85,71", p.ink) + P("53,63 60,48 67,63", p.ink);
        s += R(40, 76, 2, 4, p.b) + R(78, 76, 2, 4, p.b) + R(59, 68, 2, 5, p.b) + R(48, 88, 3, 4, p.b) + R(69, 88, 3, 4, p.b);
        s += D("M55 108V99a5 5 0 0 1 10 0V108Z", p.sky, op(0.9));
        return s;
      },
    },
    {
      id: "space",
      label: "Space shooter",
      palettes: [
        { sky: "#0d1424", ground: "#e9edf2", a: "#d98b5f", b: "#7fd6e0", ink: "#0d1424" },
        { sky: "#1a1020", ground: "#f1ece6", a: "#6fa3d9", b: "#ffb35c", ink: "#1a1020" },
      ],
      draw: (p) => {
        let s = BG(p.sky);
        const rand = rng(11);
        for (let i = 0; i < 28; i++) s += C(rand() * 120, rand() * 160, 0.4 + rand() * 0.9, "#fff", op(f(0.3 + rand() * 0.6)));
        s += C(84, 42, 18, p.a) + C(91, 36, 18, p.ink, op(0.35));
        s += E(84, 42, 30, 6, "none", ` stroke="${p.b}" stroke-width="2" transform="rotate(-18 84 42)"`);
        s += P("24,40 34,40 29,48", p.a) + P("40,26 48,26 44,33", p.a, op(0.8));
        s += R(59.2, 74, 1.6, 12, p.b, 1) + R(59.2, 94, 1.6, 10, p.b, 1, op(0.7));
        s += P("56,136 64,136 60,152", p.b, op(0.85));
        s += P("60,110 72,140 60,134 48,140", p.ground) + P("60,118 63,128 57,128", p.b);
        s += P("48,140 42,144 50,130", p.ground, op(0.8)) + P("72,140 78,144 70,130", p.ground, op(0.8));
        return s;
      },
    },
    {
      id: "farming",
      label: "Farming",
      palettes: [
        { sky: "#cfe3e8", ground: "#7a9a48", a: "#c9a95a", b: "#b8453a", ink: "#4a3328" },
        { sky: "#f4d3a1", ground: "#8a8f45", a: "#d8b36a", b: "#4f7aa8", ink: "#3a2f2a" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + C(28, 30, 10, "#ffd56b", op(0.9));
        s += E(30, 94, 50, 14, p.ground, op(0.6));
        const bands = [92, 98, 105, 114, 126, 142, 160];
        for (let i = 0; i < bands.length - 1; i++) s += R(0, bands[i], 120, bands[i + 1] - bands[i], i % 2 ? p.a : p.ground);
        s += R(72, 66, 30, 26, p.b) + P("68,68 87,52 106,68", p.ink);
        s += R(82, 76, 10, 16, PAPER, 0, op(0.9)) + S("M82 76L92 92M92 76L82 92", p.b, 1.2);
        s += R(106, 58, 10, 34, "#ddd6c8") + D("M106 58a5 5 0 0 1 10 0Z", "#ddd6c8");
        return s;
      },
    },
    {
      id: "cards",
      label: "Card game",
      palettes: [
        { sky: "#1f5a43", ground: "#174734", a: "#d64b40", b: "#c63b3b", ink: "#1d1d22" },
        { sky: "#5a2430", ground: "#471b25", a: "#e0b74d", b: "#c63b3b", ink: "#1d1d22" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + E(60, 168, 90, 46, p.ground);
        const card = (rot, inner) =>
          `<g transform="rotate(${rot} 60 128)">${R(43, 54, 34, 48, "#f6f1e6", 4)}${inner}</g>`;
        const spade = D(heart(60, 76, 7), p.ink, ` transform="rotate(180 60 77)"`) + P("57,88 63,88 60,80", p.ink);
        s += card(-18, spade);
        s += card(18, P("60,67 68,78 60,89 52,78", p.b));
        s += card(0, D(heart(60, 78, 7), p.b));
        for (let i = 0; i < 4; i++) {
          s += E(22, 146 - i * 4, 11, 4, p.a) + E(22, 146 - i * 4, 11, 4, "none", ` stroke="#fff" stroke-width="1.2" stroke-dasharray="3 3"${op(0.7)}`);
        }
        return s;
      },
    },
    {
      id: "football",
      label: "Football",
      palettes: [
        { sky: "#4f8f3f", ground: "#5c9b49", a: "#f6f6f0", b: "#1d1d1d", ink: "#1d1d1d" },
        { sky: "#3f7a52", ground: "#4a875d", a: "#f6f6f0", b: "#1d1d1d", ink: "#1d1d1d" },
      ],
      draw: (p) => {
        let s = "";
        for (let i = 0; i < 10; i++) s += R(0, i * 16, 120, 16, i % 2 ? p.sky : p.ground);
        const line = ` stroke="${p.a}" stroke-width="1.5"${op(0.85)}`;
        s += R(8, 8, 104, 144, "none", 0, line) + S("M8 80H112", p.a, 1.5, op(0.85));
        s += C(60, 80, 16, "none", line) + R(32, 8, 56, 22, "none", 0, line) + R(32, 130, 56, 22, "none", 0, line);
        s += E(74, 101, 7, 2, "#000", op(0.25)) + C(72, 96, 7, p.a);
        s += P("72,92.5 75.3,95 74,99 70,99 68.7,95", p.ink);
        return s;
      },
    },
    {
      id: "rhythm",
      label: "Rhythm",
      palettes: [
        { sky: "#14121f", ground: "#5ec2b7", a: "#f2665a", b: "#f5c451", ink: "#7aa2f7" },
        { sky: "#101a1c", ground: "#e88d67", a: "#9ad17a", b: "#f2e3a6", ink: "#e86f9a" },
      ],
      draw: (p) => {
        let s = BG(p.sky);
        const lane = [p.ground, p.a, p.b, p.ink];
        for (let i = 0; i <= 4; i++) s += S(`M${20 + i * 20} 0V160`, "#fff", 1, op(0.1));
        s += R(36.8 + 20, 40, 6.4, 64, lane[2], 3, op(0.35));
        const notes = [[0, 30], [1, 62], [3, 18], [2, 36], [0, 96], [3, 84], [1, 112], [2, 102]];
        notes.forEach(([l, y]) => (s += R(22 + l * 20, y, 16, 6, lane[l], 3)));
        s += R(20, 135, 80, 2, "#fff", 1, op(0.5));
        lane.forEach((c, i) => (s += C(30 + i * 20, 136, 6.5, "none", ` stroke="${c}" stroke-width="1.6"`)));
        s += C(70, 136, 4, lane[2]);
        return s;
      },
    },
    {
      id: "strategy",
      label: "Strategy",
      palettes: [
        { sky: "#3d6f8a", ground: "#b9ab72", a: "#5d8048", b: "#d8473b", ink: "#8b8478" },
        { sky: "#2e4a5f", ground: "#c9b98e", a: "#6b8f5a", b: "#e8b84a", ink: "#7d7466" },
      ],
      draw: (p) => {
        let s = BG(p.sky);
        const r = 11;
        for (let c = 0; c < 8; c++) {
          for (let rr = 0; rr < 9; rr++) {
            const x = 6 + c * 16.5, y = 6 + rr * 19.05 + (c % 2) * 9.5;
            const d = Math.hypot((x - 60) / 1.1, y - 84);
            if (d > 50) continue;
            const fill = (c + rr * 2) % 7 === 0 ? p.ink : (c * 3 + rr * 5) % 4 === 0 ? p.a : p.ground;
            s += P(hex(x, y, r - 0.8), fill);
          }
        }
        const tx = 6 + 3 * 16.5, ty = 6 + 4 * 19.05 + 9.5;
        s += R(tx - 4, ty - 6, 8, 10, "#2a2a2a", 1) + S(`M${tx} ${ty - 6}V${ty - 18}`, "#2a2a2a", 1.2) + P(`${tx},${ty - 18} ${tx + 9},${ty - 15} ${tx},${ty - 12}`, p.b);
        return s;
      },
    },
    {
      id: "kart",
      label: "Kart",
      palettes: [
        { sky: "#3b8fd9", ground: "#6aa84f", a: "#e94f3f", b: "#d8423a", ink: "#3a3d44" },
        { sky: "#f2c14e", ground: "#c8a46b", a: "#2f8f83", b: "#2f6fb0", ink: "#4a4038" },
      ],
      draw: (p) => {
        const track = "M20 168C20 116 66 116 62 84S16 44 46 22S108 26 102 70S82 128 104 170";
        let s = BG(p.ground);
        [[10, 20], [108, 112], [14, 92], [96, 14]].forEach(([x, y]) => (s += C(x, y, 9, "#000", op(0.18)) + C(x, y - 2, 9, "#2f5f2a", op(0.6))));
        s += S(track, "#f2efe8", 27) + S(track, p.b, 27, ` stroke-dasharray="5 5" stroke-linecap="butt"`) + S(track, p.ink, 22);
        s += S(track, "#fff", 1, ` stroke-dasharray="3 6"${op(0.45)}`);
        s += `<g transform="rotate(170 62 88)">${R(57, 82, 10, 14, p.a, 3)}${C(62, 90, 2.5, "#f3f3f3")}</g>`;
        s += `<g transform="rotate(14 101 64)">${R(96, 58, 10, 14, p.sky, 3)}${C(101, 66, 2.5, "#f3f3f3")}</g>`;
        return s;
      },
    },
    {
      id: "horror",
      label: "Horror",
      palettes: [
        { sky: "#121a1d", ground: "#1b2427", a: "#dfe3d0", b: "#f1b24a", ink: "#070a0b" },
        { sky: "#1c1414", ground: "#261b1b", a: "#e8d9c6", b: "#d6513d", ink: "#0b0707" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + C(86, 32, 14, p.a, op(0.9)) + C(92, 28, 13, p.sky, op(0.25));
        s += D("M0 120Q40 108 120 118V160H0Z", p.ground);
        s += R(28, 80, 44, 40, p.ink) + P("24,82 50,58 76,82", p.ink) + R(60, 62, 12, 30, p.ink) + P("58,64 66,46 74,64", p.ink);
        s += R(38, 92, 8, 10, p.b) + R(54, 92, 8, 10, p.b, 0, op(0.25)) + R(64, 70, 4, 6, p.b, 0, op(0.7));
        s += S("M100 122V88M100 104L90 94M100 96L110 84M100 90L106 78M90 94L86 96", p.ink, 2.2);
        s += R(0, 112, 120, 6, "#fff", 3, op(0.06)) + R(0, 132, 120, 8, "#fff", 4, op(0.05));
        s += S("M20 40l4 3 4-3M34 30l3 2 3-2", p.a, 1.2, op(0.6));
        return s;
      },
    },
    {
      id: "platformer",
      label: "Platformer",
      palettes: [
        { sky: "#8ec5e8", ground: "#9a6b46", a: "#79b94c", b: "#f4c542", ink: "#e5553f" },
        { sky: "#f6c7a6", ground: "#6e5a8a", a: "#e9a2b5", b: "#fff1a8", ink: "#2f7f9a" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + E(84, 160, 70, 40, "#fff", op(0.25));
        s += E(26, 28, 12, 6, "#fff", op(0.9)) + E(36, 25, 9, 6, "#fff", op(0.9)) + E(92, 44, 11, 5, "#fff", op(0.85));
        const plat = (x, y, w) => R(x, y, w, 8, p.ground, 2) + R(x, y, w, 3, p.a, 1.5);
        s += plat(14, 106, 34) + plat(64, 82, 42) + plat(28, 56, 26) + R(0, 140, 120, 20, p.ground) + R(0, 140, 120, 4, p.a);
        [[22, 96], [31, 96], [40, 96], [80, 72], [90, 72]].forEach(([x, y]) => (s += C(x, y, 3.2, p.b) + C(x, y, 1.6, "#fff", op(0.5))));
        s += S("M38 56V36", "#3b3b3b", 1.2) + P("38,36 49,40 38,44", p.b);
        s += R(70, 68, 11, 14, p.ink, 3) + C(78, 73, 1.6, "#fff");
        return s;
      },
    },
    {
      id: "fishing",
      label: "Fishing",
      palettes: [
        { sky: "#f2b880", ground: "#7a5a3c", a: "#3f7f93", b: "#ff8a4c", ink: "#2c2a28" },
        { sky: "#c9d9de", ground: "#6b5845", a: "#4d7a6a", b: "#e04d3f", ink: "#26292b" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + D("M78 86a16 16 0 0 1 32 0Z", p.b, op(0.85));
        s += R(0, 86, 120, 74, p.a);
        [96, 104, 114, 126, 142].forEach((y, i) => (s += R(82 + i * 2, y, 24 - i * 3, 1.6, p.b, 1, op(0.45))));
        s += S("M8 104q8-3 16 0t16 0M44 120q8-3 16 0t16 0M14 140q8-3 16 0t16 0", "#fff", 1, op(0.3));
        s += P("0,118 50,112 50,121 0,129", p.ground) + R(10, 124, 4, 30, p.ground) + R(40, 118, 4, 30, p.ground);
        s += S("M30 114L72 46", p.ink, 2) + S("M72 46Q84 70 86 110", "#fff", 0.7, op(0.7));
        s += E(86, 114, 7, 2, "none", ` stroke="#fff" stroke-width="0.8"${op(0.5)}`);
        s += C(86, 112, 3, p.b) + D("M83 112a3 3 0 0 1 6 0Z", "#fff");
        return s;
      },
    },
    {
      id: "city",
      label: "City builder",
      palettes: [
        { sky: "#a9cfe0", ground: "#e6ddc9", a: "#6c8fb0", b: "#e0a43c", ink: "#3c4450" },
        { sky: "#26324a", ground: "#4b5870", a: "#7d6b8f", b: "#f2c25c", ink: "#1b2130" },
      ],
      draw: (p) => {
        let s = BG(p.sky);
        const blocks = [[4, 92, 20, p.a], [26, 70, 18, p.ground], [46, 50, 22, p.ink], [70, 78, 16, p.a], [88, 60, 20, p.ground], [108, 96, 14, p.ink]];
        blocks.forEach(([x, y, w, fill]) => {
          s += R(x, y, w, 140 - y, fill);
          for (let wy = y + 6; wy < 134; wy += 9) for (let wx = x + 4; wx < x + w - 3; wx += 6) s += R(wx, wy, 3, 4, p.b, 0, op((wx * 7 + wy) % 5 ? 0.75 : 0.2));
        });
        s += S("M96 60V22M84 24H118M112 24V40", p.b, 1.6) + R(108, 40, 8, 6, p.b);
        s += R(0, 140, 120, 20, p.ink) + R(0, 148, 120, 2, "#fff", 0, op(0.3));
        return s;
      },
    },
    {
      id: "fighting",
      label: "Fighting",
      palettes: [
        { sky: "#e4a85c", ground: "#8a5a3c", a: "#2f5f8f", b: "#c23b3b", ink: "#2a1d16" },
        { sky: "#37455e", ground: "#262f40", a: "#e8b04a", b: "#5fb6a8", ink: "#141822" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + R(0, 124, 120, 36, p.ground);
        s += S("M0 140L120 140M0 152L120 152M60 124L40 160M60 124L80 160", "#000", 1, op(0.15));
        s += R(8, 10, 44, 6, "#000", 2, op(0.35)) + R(9, 11, 34, 4, p.a, 1.5);
        s += R(68, 10, 44, 6, "#000", 2, op(0.35)) + R(85, 11, 26, 4, p.b, 1.5);
        s += E(60, 125, 44, 3, "#000", op(0.2));
        s += C(36, 70, 7, p.a) + S("M37 78L39 100M39 85L58 80M38 85L29 94M39 100L29 123M39 100L50 123", p.a, 6);
        s += C(86, 68, 7, p.b) + S("M85 76L83 100M84 83L75 86L77 77M84 84L92 88M83 100L73 123M83 100L93 123", p.b, 6);
        s += P("64,74 66,79 71,80 66,82 65,87 63,82 58,81 63,79", "#fff", op(0.85));
        return s;
      },
    },
    {
      id: "tennis",
      label: "Tennis",
      palettes: [
        { sky: "#c4673f", ground: "#d9804f", a: "#f7f4ec", b: "#d7e94c", ink: "#2b2b2b" },
        { sky: "#2f5d8a", ground: "#3d79a8", a: "#f7f4ec", b: "#e6f04d", ink: "#1f2b38" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + P("26,36 94,36 114,150 6,150", p.ground);
        const line = (d) => S(d, p.a, 1.4);
        s += line("M26 36L94 36L114 150L6 150Z") + line("M34 36L19 150M86 36L101 150") + line("M31 58H89M22 124H98M60 58V124");
        s += S("M15 88H105", p.ink, 3) + S("M15 86H105", p.a, 1) + R(13, 80, 3, 10, p.ink) + R(104, 80, 3, 10, p.ink);
        s += E(70, 112, 4, 1.4, "#000", op(0.25)) + C(70, 66, 3.6, p.b);
        s += S("M58 74q5-4 9-6", p.b, 1.2, op(0.5));
        return s;
      },
    },
    {
      id: "logic",
      label: "Logic",
      palettes: [
        { sky: PAPER, ground: "#e6dfcf", a: "#2f3a4a", b: "#c6553f", ink: "#2f3a4a" },
        { sky: "#e9eef0", ground: "#d6dde0", a: "#2c6e6a", b: "#d08a2c", ink: "#24323a" },
      ],
      draw: (p) => {
        const pic = ["01100110", "11111111", "11111111", "11111111", "01111110", "00111100", "00011000", "00000000"];
        const done = 4;
        let s = BG(p.sky) + R(16, 34, 88, 88, p.ground, 2);
        for (let r = 0; r < 8; r++) {
          s += R(4, 37 + r * 11, 2 + ((r * 3) % 7), 3, p.ink, 1, op(0.45));
          for (let c = 0; c < 8; c++) {
            const x = 16 + c * 11, y = 34 + r * 11;
            s += R(x + 0.5, y + 0.5, 10, 10, "none", 0, ` stroke="${p.ink}" stroke-width="0.5"${op(0.25)}`);
            if (pic[r][c] === "1" && r < done) s += R(x + 1.5, y + 1.5, 8, 8, p.a, 1);
            else if (pic[r][c] === "0" && r < done + 2) s += S(`M${x + 3} ${y + 3}l5 5m0 -5l-5 5`, p.b, 1);
          }
        }
        for (let c = 0; c < 8; c++) s += R(19 + c * 11, 22 + (c % 3) * 2, 3, 8 - (c % 3) * 2, p.ink, 1, op(0.45));
        s += `<g transform="rotate(-35 92 136)">${R(66, 133, 44, 6, p.b, 1)}${P("110,133 117,136 110,139", "#e8d3a8")}</g>`;
        return s;
      },
    },
    {
      id: "match",
      label: "Match three",
      palettes: [
        { sky: "#2a2340", ground: "#e86a5a", a: "#58b4d9", b: "#f2c14a", ink: "#7ccf7a" },
        { sky: "#183a3a", ground: "#f08c5a", a: "#c9b2f0", b: "#f5e27a", ink: "#5fc7b0" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + R(12, 32, 96, 96, "#000", 8, op(0.25));
        const grid = ["abcdab", "cdabdc", "bbbacd", "dacdba", "acbdac", "cdabcd"];
        const gem = (k, x, y) => {
          if (k === "a") return C(x, y, 5.5, p.a);
          if (k === "b") return P(`${x},${y - 6.5} ${x + 6},${y} ${x},${y + 6.5} ${x - 6},${y}`, p.b);
          if (k === "c") return R(x - 5, y - 5, 10, 10, p.ground, 2);
          return P(`${x},${y - 6} ${x + 6},${y + 5} ${x - 6},${y + 5}`, p.ink);
        };
        grid.forEach((row, r) => [...row].forEach((k, c) => (s += gem(k, 20 + c * 16, 40 + r * 16))));
        s += R(13, 73, 46, 14, "none", 7, ` stroke="#fff" stroke-width="1.4"${op(0.7)}`);
        return s;
      },
    },
    {
      id: "skiing",
      label: "Skiing",
      palettes: [
        { sky: "#9fc3dd", ground: "#eef3f6", a: "#2f5a4a", b: "#d9483b", ink: "#2b3440" },
        { sky: "#f0b8a0", ground: "#f5efea", a: "#3d4f6b", b: "#2f7fc4", ink: "#30303a" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + P("0,70 30,34 52,58 78,22 120,64 120,160 0,160", "#fff", op(0.55));
        s += P("0,64 0,160 120,160 120,96", p.ground);
        const tree = (x, y, k) => P(`${x},${y - 14 * k} ${x + 6 * k},${y} ${x - 6 * k},${y}`, p.a) + R(x - 1, y, 2, 3 * k, "#5a4636");
        s += tree(14, 92, 1) + tree(26, 100, 1.2) + tree(104, 126, 1.3) + tree(92, 140, 1);
        s += S("M24 70Q60 86 40 104T66 140", p.ink, 0.8, op(0.25)) + S("M28 70Q64 86 44 104T70 140", p.ink, 0.8, op(0.25));
        s += R(56, 86, 2, 10, p.b) + R(76, 110, 2, 10, p.ink);
        s += `<g transform="rotate(-20 66 140)">${R(56, 142, 22, 1.6, p.ink, 1)}${R(58, 138, 22, 1.6, p.ink, 1)}</g>`;
        s += C(70, 120, 3.6, p.b) + S("M70 124L66 134M70 126L76 130M68 128L64 136", p.b, 3);
        return s;
      },
    },
    {
      id: "basketball",
      label: "Basketball",
      palettes: [
        { sky: "#23272f", ground: "#c58a52", a: "#e0773a", b: "#e5483d", ink: "#1c1c1c" },
        { sky: "#e9e2d4", ground: "#b98250", a: "#e0773a", b: "#2f62b0", ink: "#1c1c1c" },
      ],
      draw: (p) => {
        let s = BG(p.sky) + R(0, 136, 120, 24, p.ground);
        for (let x = 0; x < 120; x += 15) s += S(`M${x} 136V160`, "#000", 0.6, op(0.15));
        s += R(34, 22, 52, 34, "#f7f6f2", 2, ` stroke="${p.ink}" stroke-width="1"`) + R(50, 36, 20, 14, "none", 0, ` stroke="${p.b}" stroke-width="1.6"`);
        s += S("M50 64L56 84M56 64L58 84M64 64L62 84M70 64L64 84M50 64L64 84M70 64L56 84", "#fff", 0.8, op(0.75));
        s += E(60, 63, 11, 2.8, "none", ` stroke="${p.b}" stroke-width="2.4"`);
        s += E(78, 148, 12, 2.5, "#000", op(0.25)) + C(76, 108, 12, p.a);
        s += S("M76 96V120M64 108H88M68 99Q74 108 68 117M84 99Q78 108 84 117", p.ink, 1, op(0.8));
        return s;
      },
    },
  ];

  const byId = Object.fromEntries(GENRES.map((g) => [g.id, g]));

  function coverSVG(genreId, variant) {
    const g = byId[genreId];
    if (!g) throw new Error(`Unknown genre: ${genreId}`);
    const palette = g.palettes[Math.abs(variant) % g.palettes.length];
    return `<svg viewBox="0 0 120 160" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid slice">${g.draw(palette)}</svg>`;
  }

  function wallItems(count) {
    const rand = rng(2026);
    const order = GENRES.map((g) => g.id);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const n = order.length;
    const items = [];
    for (let i = 0; i < count; i++) {
      const round = Math.floor(i / n);
      items.push({ genreId: order[(i + round * 7) % n], variant: round % 2 });
    }
    return items;
  }

  function buildWall(el, count = 40, repeat = 1) {
    const set = wallItems(count)
      .map(({ genreId, variant }) =>
        `<figure class="cover">${coverSVG(genreId, variant)}<figcaption>${byId[genreId].label}</figcaption></figure>`)
      .join("");
    el.innerHTML = set.repeat(repeat);
  }

  const api = { GENRES, coverSVG, wallItems, buildWall };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GameStudioCovers = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
