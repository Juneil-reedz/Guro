import { defineConfig } from "vite";
import { resolve } from "node:path";

// Each build gets an id. The site checks /version.json now and then, and offers a refresh when a
// newer build has been deployed, so students don't stay on an old version in an open tab.
const BUILD = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || String(Date.now());

// The student website and the admin page, deployed on Vercel (see vercel.json).
export default defineConfig({
  root: "web",
  publicDir: "public",
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [{
    name: "guro-build-files",
    generateBundle(_options, bundle) {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD }) });
      const assets = Object.keys(bundle).filter((name) => name.startsWith("assets/"));
      this.emitFile({
        type: "asset",
        fileName: "offline-assets.json",
        source: JSON.stringify({ build: BUILD, paths: ["/", "/icon.png", "/manifest.webmanifest", ...assets.map((name) => "/" + name)] }),
      });
    },
  }],
  build: {
    outDir: resolve("dist-web"),
    emptyOutDir: true,
    target: "es2020",
    rollupOptions: { input: { index: resolve("web/index.html"), admin: resolve("web/admin.html"), download: resolve("web/download.html") } },
  },
  server: { port: 5175, strictPort: true },
});
