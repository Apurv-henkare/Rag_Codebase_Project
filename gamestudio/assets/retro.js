/* Pixel-art backdrops for the front page ("hills") and the Investors page ("jungle").
   Original scenes in the spirit of 16-bit platformers, drawn here in code: no game's artwork and no characters.
   Each layer is drawn once into a small canvas, scaled up with crisp pixels and repeated sideways. When motion
   is allowed the layers slide at different speeds as the page scrolls (parallax), and the clouds drift. */
(function (root) {
  "use strict";

  const TILE = 480; // width of one repeat of a scene, in scene pixels

  /* A small seeded random generator, so a scene looks the same on every visit. */
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* A skyline as one height per column. Every wave repeats a whole number of times across the tile,
     so the last column joins the first and the layer repeats without a seam. waves: [[repeats, size, shift]] */
  function heights(waves, base) {
    const out = new Array(TILE);
    for (let x = 0; x < TILE; x++) {
      let y = base;
      for (const [k, amp, shift] of waves) y += amp * Math.sin((2 * Math.PI * k * x) / TILE + shift);
      out[x] = Math.round(y);
    }
    return out;
  }

  /* ---------- drawing helpers (all positions in scene pixels; x wraps around the tile) ---------- */
  function rect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    x = ((Math.round(x) % TILE) + TILE) % TILE;
    y = Math.round(y);
    ctx.fillRect(x, y, w, h);
    if (x + w > TILE) ctx.fillRect(x - TILE, y, w, h);
  }

  function disc(ctx, cx, cy, r, color) {
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.round(Math.sqrt(r * r - dy * dy));
      rect(ctx, cx - half, cy + dy, half * 2 + 1, 1, color);
    }
  }

  /* Fill under a skyline, with a lit top edge and a dithered band below it (the 16-bit look). */
  function ground(ctx, hs, H, fill, edge, edgeRows, dither) {
    for (let x = 0; x < TILE; x++) {
      rect(ctx, x, hs[x], 1, H - hs[x], fill);
      if (edge) rect(ctx, x, hs[x], 1, edgeRows, edge);
      if (dither) for (let r = 0; r < 4; r++) if ((x + r) % 2 === 0) rect(ctx, x, hs[x] + edgeRows + r * 2, 1, 1, dither);
    }
  }

  /* ---------- the scenes ---------- */
  function cloud(ctx, x, y, s) {
    const parts = [[0, 0, s], [-1.3 * s, 0.35 * s, 0.75 * s], [1.3 * s, 0.3 * s, 0.8 * s], [0.6 * s, -0.45 * s, 0.6 * s]];
    for (const [dx, dy, r] of parts) disc(ctx, x + dx, y + dy + 2, Math.round(r), "#bcdcf2"); // shade underneath
    for (const [dx, dy, r] of parts) disc(ctx, x + dx, y + dy, Math.round(r), "#ffffff");
    rect(ctx, x - 2 * s, y + 0.55 * s, 4 * s, 2, "#bcdcf2");
  }

  function tree(ctx, x, top, rand) {
    const r = 4 + Math.floor(rand() * 4);
    rect(ctx, x - 1, top - 6, 3, 8, "#6b3d1f");
    disc(ctx, x, top - 6 - r, r, "#1f6e33");
    disc(ctx, x - 1, top - 7 - r, Math.max(2, r - 2), "#35914a");
  }

  function palm(ctx, x, H, rand) {
    const h = Math.round(H * (0.26 + rand() * 0.16));
    const lean = rand() < 0.5 ? -1 : 1;
    const bend = 6 + rand() * 10;
    let tx = x;
    for (let t = 0; t <= h; t++) {
      tx = x + lean * Math.round(bend * Math.pow(t / h, 2));
      rect(ctx, tx - 1, H - t, 3, 1, t % 4 === 0 ? "#08190f" : "#0e2a1f");
    }
    const top = H - h;
    for (const dir of [-1, 1]) {
      for (const lift of [0.5, 0, -0.6]) {
        const len = 14 + Math.floor(rand() * 8);
        for (let i = 0; i < len; i++) {
          const fx = tx + dir * i;
          const fy = top + Math.round(i * i * 0.045 - i * lift * 0.5);
          rect(ctx, fx, fy, 1, 2, "#0e2a1f");
          if (i % 2 === 0 && i > 2) rect(ctx, fx, fy + 2, 1, 2, "#0e2a1f");
        }
      }
    }
  }

  function fern(ctx, x, base, rand) {
    const leaves = 5 + Math.floor(rand() * 3);
    for (let l = 0; l < leaves; l++) {
      const a = (-0.85 + (1.7 * l) / (leaves - 1)) * (Math.PI / 2);
      const len = 12 + Math.floor(rand() * 12);
      for (let i = 0; i < len; i++) {
        const fx = x + Math.sin(a) * i;
        const fy = base - Math.cos(a) * i + (i * i) / (len * 2.2);
        rect(ctx, fx, fy, 2, 1, "#07140d");
        if (i % 3 === 1) rect(ctx, fx + (a < 0 ? -2 : 2), fy - 1, 2, 1, "#07140d");
      }
    }
  }

  function vine(ctx, x, len, rand) {
    const sway = rand() * 6;
    for (let y = 0; y < len; y++) {
      const vx = x + Math.round(Math.sin(y / 7 + sway));
      rect(ctx, vx, y, 1, 1, "#0d2618");
      if (y % 5 === 3) rect(ctx, vx + ((y / 5) % 2 < 1 ? 1 : -2), y, 2, 1, "#1a4429");
    }
  }

  /* Each scene: its layers, back to front. speed = how far it slides per pixel scrolled; drift = pixels per second. */
  const SCENES = {
    hills: [
      { speed: 0.03, drift: 5, draw(ctx, H) {
        const rand = rng(11);
        for (let i = 0; i < 8; i++) cloud(ctx, Math.floor(rand() * TILE), Math.round(H * (0.08 + rand() * 0.3)), 5 + Math.floor(rand() * 6));
      } },
      { speed: 0.06, draw(ctx, H) {
        ground(ctx, heights([[2, H * 0.05, 0.3], [5, H * 0.025, 1.1], [9, H * 0.012, 2]], H * 0.56), H, "#6fb6c7", "#a9dce6", 1);
      } },
      { speed: 0.15, draw(ctx, H) {
        const hs = heights([[3, H * 0.045, 0.8], [7, H * 0.02, 0.2], [13, H * 0.008, 1.7]], H * 0.7);
        ground(ctx, hs, H, "#2f8f3e", "#72cc52", 2, "#4aa846");
        const rand = rng(23);
        for (let i = 0; i < 9; i++) { const x = Math.floor(rand() * TILE); tree(ctx, x, hs[x], rand); }
      } },
      { speed: 0.32, draw(ctx, H) {
        const rand = rng(37);
        const hs = heights([[20, 1, 0], [7, 1.5, 1]], H * 0.86);
        ground(ctx, hs, H, "#9c5a30");
        for (let x = 0; x < TILE; x++) {
          rect(ctx, x, hs[x], 1, 4, "#5ccc3a");
          rect(ctx, x, hs[x] + 4, 1, 2, "#3a9a2a");
          for (let y = hs[x] + 12; y < H; y += 9) rect(ctx, x, y, 1, 2, "#7e4524");
          if (rand() < 0.18) rect(ctx, x, hs[x] - 1 - Math.floor(rand() * 2), 1, 2, "#5ccc3a");
          if (rand() < 0.02) rect(ctx, x, hs[x] - 3, 1, 1, rand() < 0.5 ? "#ff5a5a" : "#ffd84a");
          if (rand() < 0.03) rect(ctx, x, hs[x] + 8 + Math.floor(rand() * (H - hs[x] - 10)), 2, 1, "#c18a5a");
        }
      } },
    ],
    jungle: [
      { speed: 0.01, draw(ctx, H) {
        const rand = rng(5);
        for (let i = 0; i < 70; i++) rect(ctx, Math.floor(rand() * TILE), Math.floor(rand() * H * 0.4), 1, 1, rand() < 0.3 ? "#fff2cc" : "#b9a5d8");
        const sx = Math.round(TILE * 0.62), sy = Math.round(H * 0.6), r = Math.round(H * 0.1);
        disc(ctx, sx, sy, r, "#ff9a4a");
        disc(ctx, sx, sy - Math.round(r * 0.35), Math.round(r * 0.6), "#ffc65a");
        for (let y = 2; y < r; y += 5) ctx.clearRect(sx - r, sy + y, r * 2 + 1, 1 + Math.floor(y / 10)); // the setting-sun stripes
      } },
      { speed: 0.05, draw(ctx, H) {
        ground(ctx, heights([[2, H * 0.07, 1], [4, H * 0.04, 2.2], [11, H * 0.015, 0.5]], H * 0.62), H, "#3a2160", "#5a3a82", 1);
      } },
      { speed: 0.14, draw(ctx, H) {
        ground(ctx, heights([[3, H * 0.03, 0.4], [17, H * 0.012, 1], [29, H * 0.008, 2.4], [41, H * 0.005, 0.9]], H * 0.72), H, "#1b3a35", "#2f6150", 2, "#24493f");
      } },
      { speed: 0.26, draw(ctx, H) {
        const rand = rng(17);
        for (let i = 0; i < 6; i++) palm(ctx, Math.floor(((i + rand() * 0.6) * TILE) / 6), H, rand);
      } },
      { speed: 0.42, draw(ctx, H) {
        const rand = rng(29);
        const hs = heights([[9, H * 0.012, 0.3], [23, H * 0.006, 1.4]], H * 0.93);
        ground(ctx, hs, H, "#07140d");
        for (let i = 0; i < 14; i++) { const x = Math.floor(rand() * TILE); fern(ctx, x, hs[x] + 2, rand); }
        const top = heights([[5, H * 0.012, 0.7], [19, H * 0.008, 2.1]], H * 0.03);
        for (let x = 0; x < TILE; x++) rect(ctx, x, 0, 1, top[x], "#0a1d14");
        for (let i = 0; i < 16; i++) vine(ctx, Math.floor(rand() * TILE), Math.round(H * (0.06 + rand() * 0.24)), rand);
      } },
    ],
  };

  /* ---------- on the page ---------- */
  function pixelSize(width) {
    return width >= 1400 ? 5 : width >= 820 ? 4 : 3;
  }

  function start(doc, win) {
    const box = doc.querySelector(".backdrop[data-scene]");
    const scene = box && SCENES[box.dataset.scene];
    if (!scene || !doc.createElement("canvas").getContext) return;

    const still = win.matchMedia("(prefers-reduced-motion: reduce)");
    const layers = scene.map((spec) => {
      const el = doc.createElement("div");
      el.className = "retro-layer";
      box.appendChild(el);
      return { spec, el };
    });
    let P = 0, H = 0;

    function draw() {
      const p = pixelSize(win.innerWidth);
      const h = Math.ceil(doc.documentElement.clientHeight / p);
      if (p === P && Math.abs(h - H) < 8) return; // mobile address bars change the height a little: keep the drawing
      P = p; H = h;
      for (const { spec, el } of layers) {
        const c = doc.createElement("canvas");
        c.width = TILE;
        c.height = H;
        spec.draw(c.getContext("2d"), H);
        el.style.backgroundImage = `url(${c.toDataURL()})`;
        el.style.backgroundSize = `${TILE * P}px ${H * P}px`;
      }
      place(0);
    }

    function place(time) {
      const moving = !still.matches;
      for (const { spec, el } of layers) {
        const px = moving ? win.scrollY * spec.speed + (time / 1000) * (spec.drift || 0) : 0;
        el.style.backgroundPositionX = `${-Math.round(px / P) * P}px`; // whole scene pixels, so edges stay crisp
      }
    }

    draw();
    let timer = 0;
    win.addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(draw, 150); });
    const drifts = scene.some((s) => s.drift);
    if (drifts) {
      const tick = (t) => { if (!still.matches) place(t); win.requestAnimationFrame(tick); };
      win.requestAnimationFrame(tick);
    } else {
      win.addEventListener("scroll", () => place(0), { passive: true });
    }
    still.addEventListener?.("change", () => place(0));
  }

  if (typeof module === "object" && module.exports) module.exports = { TILE, rng, heights, SCENES, pixelSize };
  if (root.document) {
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", () => start(root.document, root));
    else start(root.document, root);
  }
})(typeof window !== "undefined" ? window : globalThis);
