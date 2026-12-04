import assert from "node:assert/strict";
import { test } from "node:test";
import { makeHandler, pickFiles } from "../api/download.js";

const ASSETS = [
  "E-Pandu_1.0.10_x64-setup.exe", "E-Pandu_1.0.10_x64-setup.exe.sig", "E-Pandu_1.0.10_x64_en-US.msi", "E-Pandu_1.0.10_x64_en-US.msi.sig",
  "E-Pandu_1.0.10_amd64.AppImage", "E-Pandu_1.0.10_amd64.AppImage.sig", "E-Pandu_1.0.10_amd64.deb", "latest.json",
].map((name, i) => ({ name, size: 1000 + i, browser_download_url: `https://example.test/${name}` }));

function response() {
  const r = { code: 0, headers: {}, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}
const call = (handler, file) => { const res = response(); return handler({ method: "GET", query: { file }, url: `/api/download?file=${file}` }, res).then(() => res); };
const ok = async () => ({ ok: true, json: async () => ({ tag_name: "v1.0.10", assets: ASSETS }) });
const down = async () => ({ ok: false, status: 403 });

test("picks one installer of each kind and skips signatures", () => {
  const f = pickFiles(ASSETS);
  assert.deepEqual(Object.keys(f).sort(), ["appimage", "deb", "exe", "msi"]);
  assert.equal(f.exe.name, "E-Pandu_1.0.10_x64-setup.exe");
  assert.equal(f.appimage.name, "E-Pandu_1.0.10_amd64.AppImage");
});

test("redirects each kind to the newest release's file", async () => {
  for (const [kind, name] of [["exe", "E-Pandu_1.0.10_x64-setup.exe"], ["msi", "E-Pandu_1.0.10_x64_en-US.msi"], ["appimage", "E-Pandu_1.0.10_amd64.AppImage"], ["deb", "E-Pandu_1.0.10_amd64.deb"]]) {
    const res = await call(makeHandler(ok), kind);
    assert.equal(res.code, 302);
    assert.equal(res.headers.location, `https://example.test/${name}`);
  }
});

test("info lists the version and file sizes without download addresses", async () => {
  const res = await call(makeHandler(ok), "info");
  assert.equal(res.code, 200);
  assert.equal(res.body.version, "1.0.10");
  assert.deepEqual(res.body.files.deb, { name: "E-Pandu_1.0.10_amd64.deb", size: 1006 });
  assert.ok(!JSON.stringify(res.body).includes("example.test"));
});

test("still sends people to a download when the release list is unreachable", async () => {
  const res = await call(makeHandler(down), "exe");
  assert.equal(res.code, 302);
  assert.match(res.headers.location, /releases\/download\/v[\d.]+\/E-Pandu_[\d.]+_x64-setup\.exe$/);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.equal((await call(makeHandler(down), "info")).code, 503);
});

test("refuses unknown files", async () => {
  assert.equal((await call(makeHandler(ok), "../secret")).code, 400);
});
