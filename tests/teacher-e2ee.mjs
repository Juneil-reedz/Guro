// Teacher app: turning on encrypted chat with a PIN, and unlocking on another computer. Run like tests/e2e.mjs
// (dev bridge on :8788 and "npm run dev"), against a class made by that test.
import { chromium } from "playwright-core";
const OUT = process.env.OUT || "/tmp";
const SITE = process.env.URL || "http://localhost:5174/";
const b = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome" });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = []; p.on("pageerror", (e) => errs.push(e.message));
let userKeys = [], pinGuard = null;
const { createHmac } = await import("node:crypto");
const pinMac = (label, part) => createHmac("sha256", "test-pepper").update(`${label}|t|${part}`).digest("base64");
await p.route("**/api/e2ee-pin", async (route) => {
  const { action, p: part } = JSON.parse(route.request().postData());
  const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (action === "setup") { pinGuard = pinMac("verify", part); return json({ s: pinMac("unlock", part) }); }
  return pinGuard === pinMac("verify", part) ? json({ s: pinMac("unlock", part) }) : json({ error: "That PIN is wrong. 9 tries left." }, 403);
});
await p.route("**/*supabase.co/**", async (route) => {
  const u = new URL(route.request().url()), path = u.pathname, m = route.request().method();
  const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (path.includes("/auth/v1/user")) return json(session.user);
  if (path.endsWith("/rest/v1/user_keys")) {
    if (m === "POST") { const rows = [].concat(JSON.parse(route.request().postData())); userKeys = rows; return json(rows, 201); }
    return json(userKeys);
  }
  return json([]);
});
// A signed-in session, as Supabase keeps it, so the PIN service can check who's asking.
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 3600, uidT = "00000000-0000-0000-0000-0000000000aa";
const jwt = `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub: uidT, email: "teacher@example.com", exp, role: "authenticated" })}.sig`;
const session = { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r", user: { id: uidT, email: "teacher@example.com", aud: "authenticated", role: "authenticated" } };
await p.addInitScript((s) => localStorage.setItem("guro-teacher-auth", s), JSON.stringify(session));
const ok = (c, msg) => { if (!c) { errs.push(msg); console.log("✗", msg); } else console.log("✓", msg); };
await p.goto(SITE + "?devaccount");
await p.waitForSelector("#splash.hide", { state: "attached", timeout: 10000 });
const tour = p.locator("[data-act=paid-tour-done]"); if (await tour.isVisible().catch(() => false)) await tour.click();
// Pretend this is a real signed-in teacher, so encryption applies.
const setState = () => p.evaluate(async () => {
  const db = await import("/src/db.js"); await db.kvSet("account", { ...db.kv("account"), userId: "00000000-0000-0000-0000-0000000000aa" });
  const c = await import("/src/cloud.js"); await c.e2eeStatus(); location.hash = "#account"; const mn = await import("/src/main.js"); await mn.render(); return c.E2EE.state;
});
ok((await setState()) === "setup", "new teacher is asked to turn on encrypted chat");
if (await tour.isVisible().catch(() => false)) await tour.click();
await p.locator(".card", { hasText: "Encrypted chat" }).locator("[data-act=e2ee]").click();
await p.fill("#pin1", "111111"); await p.fill("#pin2", "111111"); await p.click("[data-act=e2eesetup]"); await p.waitForTimeout(300);
ok(await p.locator("#pin1").isVisible(), "an easy PIN is refused");
await p.screenshot({ path: `${OUT}/teacher-e2ee-pin.png` });
await p.fill("#pin1", "739204"); await p.fill("#pin2", "739204"); await p.click("[data-act=e2eesetup]"); await p.waitForTimeout(1500);
ok(userKeys.length === 1 && !JSON.stringify(userKeys).includes("739204"), "keys stored online, sealed");
ok((await p.locator(".card", { hasText: "Encrypted chat" }).innerText()).includes("On"), "Account shows encrypted chat on");
// Another computer: the key isn't here, so the teacher unlocks with the recovery key.
await p.evaluate(async () => { indexedDB.deleteDatabase("epandu-keys"); const c = await import("/src/cloud.js"); await c.keyring().forget(); });
ok((await setState()) === "recover", "on a new computer, the PIN is needed");
await p.evaluate(() => { location.hash = "#messages"; }); await p.waitForTimeout(300);
await p.evaluate(async () => { const mn = await import("/src/main.js"); await mn.render(); });
const bar = await p.locator(".e2eebar").innerText().catch(() => "");
ok(bar.includes("Unlock your messages on this computer"), "Messages page asks to unlock");
if (await tour.isVisible().catch(() => false)) await tour.click();
await p.click(".e2eebar [data-act=e2ee]"); await p.fill("#pin", "000000"); await p.click("[data-act=e2eeunlock]");
await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("PIN is wrong"));
ok(true, "wrong PIN refused");
await p.fill("#pin", "739204"); await p.click("[data-act=e2eeunlock]"); await p.waitForTimeout(1500);
await p.evaluate(async () => { const mn = await import("/src/main.js"); await mn.render(); });
ok(await p.locator(".e2ee-note").isVisible(), "unlocked: chats show they're end-to-end encrypted");
await p.screenshot({ path: `${OUT}/teacher-e2ee-messages.png` });
console.log(errs.length ? "ERRORS: " + errs.join(" | ") : "no page errors");
await b.close();
process.exit(errs.length ? 1 : 0);
