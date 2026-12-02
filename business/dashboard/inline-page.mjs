// Pack the single-file build (dist-page/, from `vite build --mode page`) into one self-contained page body for claude.ai:
// CSS and JS inlined, no html/head/body shell. Run with `npm run page`; output: dist-page/ball-games.html
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dist = process.argv[2] || "dist-page";
const out = process.argv[3] || join(dist, "ball-games.html");
const html = readFileSync(join(dist, "index.html"), "utf8");

const cssTags = [...html.matchAll(/<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/g)];
const jsTags = [...html.matchAll(/<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/g)];
if (cssTags.length !== 1 || jsTags.length !== 1) {
  throw new Error(`expected one CSS and one JS file, found ${cssTags.length} and ${jsTags.length}: build with --mode page`);
}
if (/<link rel="modulepreload"/.test(html)) throw new Error("the build still has lazy chunks: build with --mode page");

let jsText = readFileSync(join(dist, jsTags[0][1]), "utf8");
const cssText = readFileSync(join(dist, cssTags[0][1]), "utf8");
if (/import\(\s*["'`]\.\/?assets\//.test(jsText)) throw new Error("the JS still imports another chunk at run time");

// Review text inside the search index could contain "</script"; inside a JS string "<\/script" means the same thing.
const closers = (jsText.match(/<\/script/gi) || []).length;
jsText = jsText.replace(/<\/script/gi, "<\\/script");
if (/<\/style/i.test(cssText)) throw new Error("CSS contains a closing style tag; cannot inline safely");

const title = html.match(/<title>[\s\S]*?<\/title>/)[0];
const fonts = html.match(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/)?.[0] || "";
const page = [
  title,
  '<link rel="preconnect" href="https://fonts.googleapis.com">',
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
  fonts,
  `<style>${cssText}</style>`,
  '<div id="root"></div>',
  `<script type="module">${jsText}</script>`,
].join("\n");
writeFileSync(out, page);
console.log(`wrote ${out}: ${(page.length / 1024 / 1024).toFixed(2)} MB${closers ? ` (escaped ${closers} "</script" in strings)` : ""}`);
