import { defineConfig } from "vite";
import { resolve } from "node:path";

// The student website and the admin page, deployed on Vercel (see vercel.json).
export default defineConfig({
  root: "web",
  publicDir: "public",
  build: {
    outDir: resolve("dist-web"),
    emptyOutDir: true,
    target: "es2020",
    rollupOptions: { input: { index: resolve("web/index.html"), admin: resolve("web/admin.html") } },
  },
  server: { port: 5175, strictPort: true },
});
