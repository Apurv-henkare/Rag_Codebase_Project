import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `vite build --mode page` makes one JS and one CSS file (no lazy chunks), so inline-page.mjs can pack the
// whole dashboard, the Ask section and its search index included, into a single self-contained page.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: "./",
  build: mode === "page"
    ? {
        outDir: "dist-page",
        cssCodeSplit: false,
        chunkSizeWarningLimit: 10000,
        rolldownOptions: { output: { inlineDynamicImports: true } },
      }
    : {},
}));
