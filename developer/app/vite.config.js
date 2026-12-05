import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The GameStudio server serves dist/ at /workspace/developer/ to developer sessions only.
// `npm run dev` sends the assistant's requests to a GameStudio server on port 8000: sign in there
// as a developer first, in the same browser.
export default defineConfig({
  plugins: [react()],
  base: "./",
  server: { proxy: { "/workspace": "http://localhost:8000" } },
});
