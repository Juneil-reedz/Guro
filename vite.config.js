import { defineConfig } from "vite";

// The teacher desktop app. In a plain browser, /api goes to the dev bridge (npm run bridge).
export default defineConfig({
  clearScreen: false,
  server: { port: 5174, strictPort: true, proxy: { "/api": "http://127.0.0.1:8788" } },
  build: { target: "es2021", outDir: "dist", emptyOutDir: true },
});
