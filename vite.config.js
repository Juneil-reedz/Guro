import { defineConfig } from "vite";

// The teacher desktop app. In a plain browser, /api goes to the dev bridge (npm run bridge).
export default defineConfig(({ mode }) => ({
  clearScreen: false,
  server: { port: mode === "free" ? 5176 : 5174, strictPort: true, proxy: { "/api": "http://127.0.0.1:8788" } },
  build: { target: "es2021", outDir: mode === "free" ? "dist-free" : "dist", emptyOutDir: true },
}));
