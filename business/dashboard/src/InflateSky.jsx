// The page background: Inflate's "sky" level backdrop (developer/game_project/src/art/Background.lua),
// redrawn here the same way: a dithered sky, drifting clouds and two rows of hills, in the game's palette.
// The pictures are built once at the game's own size (320 x 180) and scaled up with sharp pixels.
// Scrolling the page moves the layers a little (parallax); nothing moves when reduced motion is on.
import { useEffect, useRef } from "react";

const SCENE_W = 320; // Inflate's BASE_WIDTH and BASE_HEIGHT
const SCENE_H = 180;
const LAYER_W = 640; // the cloud and hill layers wrap every 640 game pixels

// Inflate's palette (src/art/Palette.lua), the letters it uses for the sky level
const PAL = { S: "#41a6f6", C: "#73eff7", W: "#f4f4f4", g: "#94b0c2", G: "#38b764", L: "#a7f070", T: "#257179" };
const RGB = Object.fromEntries(Object.entries(PAL).map(([k, hex]) => [k, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))]));

// 4x4 Bayer matrix: the game's ordered dithering
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
export const bayer = (x, y) => (BAYER[y % 4][x % 4] + 0.5) / 16;

// seamless ridge: a sum of sines whose periods divide LAYER_W. waves: [amplitude, frequency, phase]
export function ridge(x, base, waves) {
  let y = base;
  for (const [amp, freq, phase] of waves) y += amp * Math.sin((2 * Math.PI * freq * x) / LAYER_W + phase);
  return Math.floor(y + 0.5);
}

// a small seeded random generator, so the clouds look the same on every visit
function rng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)); // whole number from lo to hi, like love.math's random
}

function picture(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(w, h);
  paint((x, y, letter) => {
    const [r, g, b] = RGB[letter];
    const i = (y * w + x) * 4;
    img.data[i] = r;
    img.data[i + 1] = g;
    img.data[i + 2] = b;
    img.data[i + 3] = 255;
  });
  ctx.putImageData(img, 0, 0);
  return { url: c.toDataURL(), w, h };
}

// solid top colour, a short dithered seam, solid bottom colour
function gradient(top, bottom, seamTop, seamBottom) {
  return picture(SCENE_W, SCENE_H, (set) => {
    for (let y = 0; y < SCENE_H; y++) {
      const t = (y - seamTop) / (seamBottom - seamTop);
      for (let x = 0; x < SCENE_W; x++) set(x, y, t > bayer(x, y) ? bottom : top);
    }
  });
}

// clouds: unions of pixel circles, white on top, light slate underneath
function clouds() {
  const h = 70;
  const random = rng(7);
  const blobs = [];
  for (let c = 0; c <= 5; c++) {
    const cx = c * (LAYER_W / 6) + random(0, 50);
    const cy = random(18, 48);
    const n = random(3, 5);
    for (let i = 1; i <= n; i++) blobs.push([cx + (i - (n + 1) / 2) * random(7, 10), cy + random(-3, 2), random(6, 11)]);
  }
  const inside = (x, y) =>
    blobs.some(([bx, by, r]) => {
      let dx = Math.abs(x - bx);
      dx = Math.min(dx, LAYER_W - dx);
      const dy = (y - by) * 1.6; // flatter clouds
      return dx * dx + dy * dy <= r * r;
    });
  return picture(LAYER_W, h, (set) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < LAYER_W; x++) if (inside(x, y)) set(x, y, inside(x, y + 2) ? "W" : "g");
  });
}

// hills: body colour, a 1px rim on top, optionally dithered into a darker colour near the bottom
function hills(base, waves, body, rim, dark, darkFrom) {
  return picture(LAYER_W, SCENE_H, (set) => {
    for (let x = 0; x < LAYER_W; x++) {
      const top = ridge(x, base, waves);
      for (let y = Math.max(0, top); y < SCENE_H; y++) {
        let letter = body;
        if (y === top) letter = rim;
        else if (dark && y >= darkFrom && ((y - darkFrom) / (SCENE_H - darkFrom)) * 1.6 > bayer(x, y)) letter = dark;
        set(x, y, letter);
      }
    }
  });
}

let art = null;
function buildArt() {
  art ??= {
    sky: gradient("S", "C", 70, 92),
    clouds: clouds(),
    far: hills(112, [[10, 2, 0.0], [6, 5, 1.3], [3, 11, 2.1]], "g", "W"),
    near: hills(138, [[8, 3, 0.7], [5, 7, 2.4], [2, 13, 0.3]], "G", "L", "T", 152),
  };
  return art;
}

// screen pixels per game pixel: the scene fills the screen's height, but never gets so big on a
// narrow phone that only a sliver of it shows (then plain sky fills the space above, as in the game)
export function pixelSize(width, height) {
  return Math.max(2, Math.min(Math.ceil(height / SCENE_H), Math.ceil(width / 200)));
}

// how far each layer moves per pixel scrolled, as in the game (clouds 0.1, far 0.25, near 0.5 of the camera)
const LAYERS = [
  { key: "sky", speed: 0 },
  { key: "clouds", speed: 0.05, drift: 4 }, // drift: game pixels per second
  { key: "far", speed: 0.125 },
  { key: "near", speed: 0.25 },
];

export function InflateSky() {
  const refs = useRef([]);

  useEffect(() => {
    const pics = buildArt();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let P = 0;
    let raf = 0;
    const last = [];

    const size = () => {
      P = pixelSize(window.innerWidth, window.innerHeight);
      LAYERS.forEach(({ key }, i) => {
        const el = refs.current[i];
        const pic = pics[key];
        el.style.height = `${SCENE_H * P}px`;
        el.style.backgroundImage = `url(${pic.url})`;
        el.style.backgroundSize = `${pic.w * P}px ${pic.h * P}px`;
        last[i] = null;
      });
    };

    const place = (time) => {
      const scroll = window.scrollY;
      LAYERS.forEach(({ speed, drift = 0 }, i) => {
        const moving = still.matches ? 0 : scroll * speed + (drift * P * time) / 1000;
        const x = -Math.round(moving / P) * P; // whole game pixels, so the art stays crisp
        if (x !== last[i]) {
          refs.current[i].style.backgroundPositionX = `${x}px`;
          last[i] = x;
        }
      });
    };

    const loop = (time) => {
      place(time);
      raf = requestAnimationFrame(loop);
    };

    let timer = 0;
    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { size(); place(performance.now()); }, 150);
    };

    size();
    place(0);
    raf = requestAnimationFrame(loop);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <div className="inflate-sky" aria-hidden="true">
      {LAYERS.map(({ key }, i) => (
        <div key={key} className="sky-layer" ref={(el) => { refs.current[i] = el; }} />
      ))}
    </div>
  );
}
