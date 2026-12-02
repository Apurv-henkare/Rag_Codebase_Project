/* GameStudio front page: cover wall, 3D tiles, the vision scroll scene and the 1 / 2 select keys. */
(function (root) {
  "use strict";

  const TARGETS = { 1: "investors.html", 2: "projects.html" };
  const EDITABLE = new Set(["INPUT", "TEXTAREA", "SELECT"]);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const round = (n, d = 100) => Math.round(n * d) / d || 0;

  function shortcutTarget(e) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return null;
    const t = e.target;
    if (t && (EDITABLE.has(t.tagName) || t.isContentEditable)) return null;
    return TARGETS[e.key] || null;
  }

  /* Tilt toward the pointer: the side under the pointer dips away by up to `max` degrees. */
  function tilt(px, py, rect, max) {
    const nx = clamp(((px - rect.left) / rect.width) * 2 - 1, -1, 1);
    const ny = clamp(((py - rect.top) / rect.height) * 2 - 1, -1, 1);
    return { rx: round(-ny * max), ry: round(nx * max) };
  }

  /* How far through a sticky section the page has scrolled, 0 to 1. */
  function progress(scrollY, top, height, vh) {
    const span = height - vh;
    if (span <= 0) return 0;
    return clamp((scrollY - top) / span, 0, 1);
  }

  /* A panel `d` steps from the current one: flat at 0 (with a short hold), the next lies back below, the last tips up.
     Each moves over a short window so the two barely overlap halfway between goals. */
  const HOLD = 0.15;
  const SPAN = 0.4;
  function panelState(d) {
    const a = clamp((Math.abs(d) - HOLD) / SPAN, 0, 1);
    if (a === 0) return { opacity: 1, transform: "translate3d(0px, 0px, 0px) rotateX(0deg)" };
    const r = (n) => round(n, 10);
    const transform = d < 0
      ? `translate3d(0px, ${r(a * 140)}px, ${-r(a * 220)}px) rotateX(${r(a * 55)}deg)`
      : `translate3d(0px, ${-r(a * 110)}px, ${-r(a * 180)}px) rotateX(${-r(a * 35)}deg)`;
    return { opacity: round(1 - a, 1000), transform };
  }

  function start(doc) {
    const covers = root.GameStudioCovers;
    const motion = !(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (motion) doc.documentElement.classList.add("motion");

    /* Cover wall: two identical sets so the drift loops without a seam. */
    const track = doc.querySelector(".wall-track");
    const wall = doc.querySelector(".wall");
    if (track && covers) covers.buildWall(track, 42, 2);

    /* Cube faces in the vision scene. */
    if (covers) {
      doc.querySelectorAll(".face[data-genre]").forEach((face) => {
        face.innerHTML = covers.coverSVG(face.dataset.genre, +face.dataset.variant || 0);
      });
    }

    if (motion) {
      const hero = doc.querySelector(".hero");
      if (hero && wall) {
        hero.addEventListener("pointermove", (e) => {
          const { rx, ry } = tilt(e.clientX, e.clientY, { left: 0, top: 0, width: root.innerWidth, height: root.innerHeight }, 3);
          wall.style.setProperty("--tx", `${ry}deg`);
          wall.style.setProperty("--ty", `${rx}deg`);
        });
        if (track && "IntersectionObserver" in root) {
          new IntersectionObserver(([en]) => track.classList.toggle("is-paused", !en.isIntersecting)).observe(hero);
        }
      }

      doc.querySelectorAll(".tile").forEach((tile) => {
        tile.addEventListener("pointermove", (e) => {
          if (e.pointerType === "touch") return;
          const box = tile.getBoundingClientRect();
          const { rx, ry } = tilt(e.clientX, e.clientY, box, 8);
          tile.style.setProperty("--rx", `${rx}deg`);
          tile.style.setProperty("--ry", `${ry}deg`);
          tile.style.setProperty("--mx", `${round(((e.clientX - box.left) / box.width) * 100, 1)}%`);
          tile.style.setProperty("--my", `${round(((e.clientY - box.top) / box.height) * 100, 1)}%`);
        });
        tile.addEventListener("pointerleave", () => ["--rx", "--ry", "--mx", "--my"].forEach((p) => tile.style.removeProperty(p)));
      });

      const section = doc.querySelector(".vision");
      const panels = [...doc.querySelectorAll(".panel")];
      const stage = doc.querySelector(".stage");
      if (section && panels.length) {
        const n = panels.length;
        let queued = false;
        const paint = () => {
          queued = false;
          const p = progress(root.scrollY, section.offsetTop, section.offsetHeight, root.innerHeight);
          const at = p * (n - 1);
          panels.forEach((el, k) => {
            const s = panelState(at - k);
            el.style.transform = s.transform;
            el.style.opacity = s.opacity;
            el.style.visibility = s.opacity > 0 ? "visible" : "hidden";
          });
          if (stage) stage.style.setProperty("--turn", `${round(at * 90, 10)}deg`);
        };
        const queue = () => { if (!queued) { queued = true; root.requestAnimationFrame(paint); } };
        root.addEventListener("scroll", queue, { passive: true });
        root.addEventListener("resize", queue);
        paint();
      }

    }

    doc.addEventListener("keydown", (e) => {
      const href = shortcutTarget(e);
      if (!href) return;
      doc.querySelectorAll(`.tile[data-key="${e.key}"]`).forEach((tile) => tile.classList.add("is-pressed"));
      root.setTimeout(() => (root.location.href = href), motion ? 140 : 0);
    });
  }

  const api = { shortcutTarget, tilt, progress, panelState };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GameStudioMain = api;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => start(document));
    else start(document);
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
