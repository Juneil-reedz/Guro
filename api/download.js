// Sends people to the newest E-Pandu installer, for the download page (web/download.html).
//
//   GET /api/download?file=exe        Windows installer          (also msi, appimage, deb)
//   GET /api/download?file=info       { version, files: { exe: { name, size }, ... } } for the page
//
// It asks the release list for the latest finished release, so the page never offers a version whose
// installers are still being built. Answers are cached by Vercel for 10 minutes.
import { readFileSync } from "node:fs";

const REPO = "Juneil-reedz/guro";
export const KINDS = {
  exe: (n) => n.endsWith("-setup.exe"),
  msi: (n) => n.endsWith(".msi"),
  appimage: (n) => n.endsWith(".AppImage"),
  deb: (n) => n.endsWith(".deb"),
};

// Pick the installer of each kind from a release's file list (signature files are skipped).
export function pickFiles(assets = []) {
  const files = {};
  for (const [kind, test] of Object.entries(KINDS)) {
    const a = assets.find((x) => test(x.name));
    if (a) files[kind] = { name: a.name, size: a.size, url: a.browser_download_url };
  }
  return files;
}

async function latest(fetchImpl) {
  const r = await fetchImpl(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "e-pandu-download", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) },
  });
  if (!r.ok) throw new Error(`release list answered ${r.status}`);
  const rel = await r.json();
  return { version: String(rel.tag_name || "").replace(/^v/, ""), files: pickFiles(rel.assets) };
}

// If the release list can't be reached, fall back to the file names of the version this site was built with.
function fallback(kind) {
  let version = "";
  try { version = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8")).version; } catch {}
  if (!version) return `https://github.com/${REPO}/releases/latest`;
  const name = { exe: `E-Pandu_${version}_x64-setup.exe`, msi: `E-Pandu_${version}_x64_en-US.msi`, appimage: `E-Pandu_${version}_amd64.AppImage`, deb: `E-Pandu_${version}_amd64.deb` }[kind];
  return `https://github.com/${REPO}/releases/download/v${version}/${name}`;
}

export function makeHandler(fetchImpl = fetch) {
  return async function handler(req, res) {
    if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).json({ error: "GET only" });
    const file = String(req.query?.file || new URL(req.url, "http://x").searchParams.get("file") || "").toLowerCase();
    if (file !== "info" && !KINDS[file]) return res.status(400).json({ error: "Ask for file=exe, msi, appimage, deb or info." });
    let rel = null;
    try { rel = await latest(fetchImpl); } catch (e) { console.error("download:", e.message); }
    if (file === "info") {
      if (!rel) { res.setHeader("Cache-Control", "no-store"); return res.status(503).json({ error: "Downloads can't be listed right now." }); }
      res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=86400");
      const files = Object.fromEntries(Object.entries(rel.files).map(([k, f]) => [k, { name: f.name, size: f.size }]));
      return res.status(200).json({ version: rel.version, files });
    }
    const target = rel?.files[file]?.url;
    res.setHeader("Cache-Control", target ? "public, s-maxage=600, stale-while-revalidate=86400" : "no-store");
    res.setHeader("Location", target || fallback(file));
    return res.status(302).end();
  };
}

export default makeHandler();
