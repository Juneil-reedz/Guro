// Admin page run against a pretend Supabase (network mocked): sign-in, teacher list, every action, requests.
import { chromium } from "playwright-core";
const SITE = (process.env.URL || "http://localhost:4173/") + "admin.html";
const OUT = process.env.OUT || "/tmp";
const b = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome" });
const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
const errs = [];
p.on("pageerror", (e) => errs.push("page: " + e.message));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "ad", email: "areedzgonzales@gmail.com", exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.sig`;
const user = { id: "ad", email: "areedzgonzales@gmail.com", aud: "authenticated", role: "authenticated" };
const DAY = 86400e3, iso = (d) => new Date(Date.now() + d * DAY).toISOString();
const base = { school: "Sample College", classes: 2, students: 40, created_at: iso(-10), last_seen: iso(-1), note: "", polar_trial_ends: null, polar_trial_cancels: false, polar_customer: false, manual_paid_until: null, paid_until: null, trial_ends: null, active: true };
let teachers = [
  { ...base, id: "t1", email: "maria@x.com", name: "Maria Santos", plan: "trial", trial_ends: iso(20) },
  { ...base, id: "t2", email: "jose@x.com", name: "Jose Reyes", plan: "free", active: false },
  { ...base, id: "t3", email: "ana@x.com", name: "Ana Cruz", plan: "paid", paid_until: iso(15), manual_paid_until: iso(15) },
  { ...base, id: "t4", email: "leo@x.com", name: "Leo Tan", plan: "trial", trial_ends: iso(9), polar_trial_ends: iso(9), polar_customer: true },
  { ...base, id: "t5", email: "school@x.com", name: "Partner School", plan: "comp" },
];
let feedback = [
  { id: "f1", sender: "t2", email: "jose@x.com", kind: "Payment", body: "Payment for 3 month(s), ₱897. Reference: 1009 876 543210", app: "E-Pandu 1.0.8", done: false, created_at: iso(-0.1) },
  { id: "f2", sender: "t1", email: "maria@x.com", kind: "Idea", body: "Please add a seat plan.", app: "E-Pandu 1.0.8", done: false, created_at: iso(-1) },
];
const calls = [];
await p.route("**/*supabase.co/**", async (route) => {
  const u = new URL(route.request().url()), path = u.pathname, m = route.request().method();
  const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const body = () => JSON.parse(route.request().postData() || "{}");
  if (path.includes("/auth/v1/token")) return json({ access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user });
  if (path.includes("/auth/v1/user")) return json(user);
  if (path.includes("/auth/v1/logout")) return route.fulfill({ status: 204 });
  if (path.endsWith("/rpc/admin_teachers")) return json(teachers);
  if (path.endsWith("/rpc/admin_set_plan")) {
    const x = body(); calls.push(["plan", x.p_teacher, x.p_plan, x.p_months]);
    teachers = teachers.map((t) => (t.id !== x.p_teacher ? t : x.p_plan === "paid" ? { ...t, plan: "paid", paid_until: iso(30 * x.p_months), manual_paid_until: iso(30 * x.p_months) } : x.p_plan === "trial" ? { ...t, plan: "trial", trial_ends: iso(30) } : { ...t, plan: "free", paid_until: null, manual_paid_until: null, trial_ends: null }));
    return json(teachers.find((t) => t.id === x.p_teacher));
  }
  if (path.endsWith("/rpc/admin_set_complimentary")) { const x = body(); calls.push(["comp", x.p_teacher, x.p_on]); teachers = teachers.map((t) => (t.id === x.p_teacher ? { ...t, plan: x.p_on ? "comp" : "free" } : t)); return json({}); }
  if (path.endsWith("/rpc/admin_set_note")) { const x = body(); calls.push(["note", x.p_teacher, x.p_note]); return route.fulfill({ status: 204 }); }
  if (path.endsWith("/rest/v1/feedback")) {
    if (m === "PATCH") { const id = u.searchParams.get("id").slice(3), x = body(); calls.push(["feedback", id, x.done]); feedback = feedback.map((f) => (f.id === id ? { ...f, ...x } : f)); return route.fulfill({ status: 204 }); }
    return json(feedback);
  }
  return json([]);
});
const toast = async () => (await p.locator("#toasts .nt b").allInnerTexts()).slice(-1)[0];
let failed = 0;
async function step(name, fn) { try { await fn(); console.log("✓", name, "→", await toast()); } catch (e) { failed++; console.log("✗", name, e.message.split("\n")[0]); await p.screenshot({ path: `${OUT}/admin-fail-${name.replace(/\W+/g, "-")}.png` }); } }
const statusOf = (name) => p.locator("tr", { hasText: name }).locator("td >> nth=1").innerText();

await p.goto(SITE);
await step("sign in", async () => { await p.fill("#e", "areedzgonzales@gmail.com"); await p.fill("#p", "secret"); await p.click("button.btn.pri"); await p.waitForSelector(".ateach"); });
await step("statuses", async () => {
  const want = { "Maria Santos": "Trial to", "Jose Reyes": "Basic", "Ana Cruz": "Paid to", "Leo Tan": "Subscribed · first charge", "Partner School": "Complimentary" };
  for (const [n, s] of Object.entries(want)) if (!(await statusOf(n)).includes(s)) throw new Error(`${n} should show "${s}"`);
  if ((await p.locator(".anum").first().innerText()) !== "5") throw new Error("Teacher count wrong");
});
await p.screenshot({ path: `${OUT}/admin-01.png`, fullPage: true });
await step("Move to Basic only where it does something", async () => {
  for (const [n, has] of [["Maria Santos", true], ["Ana Cruz", true], ["Leo Tan", false], ["Jose Reyes", false], ["Partner School", false]]) {
    const c = await p.locator("tr", { hasText: n }).locator("[data-act=basic]").count();
    if (!!c !== has) throw new Error(`${n}: Move to Basic ${has ? "missing" : "shown"}`);
  }
});
await step("search", async () => { await p.fill("#aq", "ana"); if ((await p.locator(".ateach tr").count()) !== 2) throw new Error("Search didn't filter"); await p.fill("#aq", ""); });
await step("filter: paying", async () => { await p.click("[data-tf=paid]"); const rows = await p.locator(".ateach tr").count(); await p.click("[data-tf=all]"); if (rows !== 3) throw new Error(`Paying should list 2, got ${rows - 1}`); });
await step("add paid time", async () => { await p.locator("tr", { hasText: "Jose Reyes" }).locator("select").selectOption("3"); await p.locator("tr", { hasText: "Jose Reyes" }).locator("[data-act=paid]").click(); await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("3 months added")); if (!(await statusOf("Jose Reyes")).includes("Paid to")) throw new Error("Not shown as paid"); });
await step("trial needs a second click", async () => {
  const btn = p.locator("tr", { hasText: "Ana Cruz" }).locator("[data-act=trial]");
  await btn.click(); if (calls.some((c) => c[2] === "trial")) throw new Error("Trial started on the first click");
  if ((await btn.innerText()) !== "Give 30 days?") throw new Error("No confirmation shown");
  await btn.click(); await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("30-day free trial started"));
});
await step("move to Basic", async () => { const btn = p.locator("tr", { hasText: "Maria Santos" }).locator("[data-act=basic]"); await btn.click(); await btn.click(); await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("Moved to Basic")); if (!(await statusOf("Maria Santos")).includes("Basic")) throw new Error("Still on trial"); });
await step("complimentary on and off", async () => {
  await p.locator("tr", { hasText: "Jose Reyes" }).locator("[data-act=comp]").click(); await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("now free"));
  const off = p.locator("tr", { hasText: "Jose Reyes" }).locator("[data-act=comp]"); await off.click(); await off.click(); await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("Complimentary access ended"));
});
await step("note", async () => { const n = p.locator("tr", { hasText: "Leo Tan" }).locator(".anote"); await n.fill("Asked about invoices"); await n.press("Tab"); await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("Note saved")); if (!calls.some((c) => c[0] === "note" && c[2] === "Asked about invoices")) throw new Error("Note not sent"); });
await step("payment request: add months and mark handled", async () => {
  await p.click("[data-act=payok]"); await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("marked as handled"));
  if (!calls.some((c) => c[0] === "plan" && c[2] === "paid" && c[3] === 3)) throw new Error("Months not added");
  if (!feedback.find((f) => f.id === "f1").done) throw new Error("Request not marked handled");
});
await step("requests: handle and reopen", async () => {
  await p.click("[data-act=done]"); await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("Marked as handled"));
  await p.getByText("Nothing to handle.").waitFor(); await p.click("[data-ff=all]"); await p.click("[data-act=undone] >> nth=0");
  await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("Reopened"));
});
await p.screenshot({ path: `${OUT}/admin-02.png`, fullPage: true });
await step("sign out", async () => { await p.click("[data-act=out]"); await p.waitForSelector("#f"); });
console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : "no page errors");
await b.close();
process.exit(failed || errs.length ? 1 : 0);
