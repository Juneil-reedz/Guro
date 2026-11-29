// Student website run against a pretend Supabase (network mocked), to check screens and flows.
import { chromium } from "playwright-core";
const SITE = process.env.URL || "http://localhost:4173/";
const OUT = process.env.OUT || "/tmp";
const b = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome" });
const p = await b.newPage({ viewport: { width: 400, height: 860 } });
const errs = [];
p.on("pageerror", (e) => errs.push("page: " + e.message));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "u1", email: "bea@x.com", exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.sig`;
const user = { id: "u1", email: "bea@x.com", aud: "authenticated", role: "authenticated" };
const C = "c1", R = "r1";
let joined = false, subs = [], msgs = [{ id: "m1", class_id: C, roster_id: R, sender: "t1", sender_name: "Prof. Santos", from_teacher: true, body: "Hi Bea, please see me after class.", created_at: new Date(Date.now() - 3600e3).toISOString() }];
await p.route("**/*supabase.co/**", async (route) => {
  const u = new URL(route.request().url()), path = u.pathname, m = route.request().method();
  const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (path.includes("/auth/v1/signup") || path.includes("/auth/v1/token")) return json({ access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user });
  if (path.includes("/auth/v1/user")) return json(user);
  if (path.includes("/auth/v1/logout")) return route.fulfill({ status: 204 });
  if (path.endsWith("/rpc/join_class")) { const body = JSON.parse(route.request().postData()); if (body.p_student_no !== "2026-001") return json({ message: "Your student number is not on this class list yet. Ask your teacher to add you." }, 400); joined = true; return json({ class_id: C, code: "IT 213", title: "Data Structures", section: "BSIT 2B", name: "Bea Bautista", approved: true }); }
  if (path.endsWith("/rpc/my_pending")) return json([]);
  if (path.endsWith("/rest/v1/profiles")) return json(null);
  if (path.endsWith("/rpc/class_photos")) return json([]);
  if (path.endsWith("/rest/v1/roster")) return json(joined ? [{ id: R, class_id: C, student_no: "2026-001", name: "Bea Bautista", student_user: "u1", approved: true, removed: false }] : []);
  if (path.endsWith("/rest/v1/classes")) return json([{ id: C, code: "IT 213", title: "Data Structures & Algorithms", section: "BSIT 2B", schedule: "TTh 10:00–11:30 AM", room: "R-304", color: "#c6402b", teacher_name: "Prof. Maria Santos", chat_locked: false, archived: false }]);
  if (path.endsWith("/rest/v1/posts")) return json([{ id: "p1", class_id: C, title: "Quiz 4 on Thursday", body: "Covers stacks and queues.", files: [{ name: "Stacks.pptx", path: "c1/p1/Stacks.pptx" }], created_at: new Date().toISOString(), deleted: false }]);
  if (path.endsWith("/rest/v1/assignments")) return json([{ id: "a1", class_id: C, title: "Lab 3: Linked lists", instructions: "Upload your .java files as a PDF.", due_at: new Date(Date.now() + 3 * 86400e3).toISOString(), max_score: 50, deleted: false }]);
  if (path.endsWith("/rest/v1/submissions")) { if (m === "POST") { subs = [{ id: "s1", assignment_id: "a1", roster_id: R, class_id: C, files: JSON.parse(route.request().postData()).files || JSON.parse(route.request().postData())[0]?.files, score: null, feedback: "" }]; return json(subs, 201); } return json(subs); }
  if (path.endsWith("/rest/v1/grades")) return json([{ roster_id: R, class_id: C, term: "Midterm", published_at: new Date().toISOString(), data: { term: "Midterm", pct: 88.4, grade: "1.75", pass: 75, comps: [{ name: "Quizzes", w: 30, pct: 85, items: [{ name: "Q1", max: 20, score: 17 }, { name: "Q2", max: 20, score: 17 }] }, { name: "Major exam", w: 70, pct: 90, items: [{ name: "Exam", max: 80, score: 72 }] }], attendance: { P: 9, L: 1, A: 1, E: 0, total: 11 } } }]);
  if (path.endsWith("/rest/v1/messages")) { if (m === "POST") { const body = JSON.parse(route.request().postData()); const row = { id: "m" + (msgs.length + 1), sender: "u1", sender_name: "Bea Bautista", from_teacher: false, created_at: new Date().toISOString(), ...(Array.isArray(body) ? body[0] : body) }; msgs.push(row); return json(row, 201); } return json(msgs); }
  if (path.includes("/storage/v1/object/work")) return json({ Key: "work/x" });
  if (path.includes("/storage/v1/object/sign")) return json({ signedURL: "/object/sign/x?token=1" });
  return json([]);
});
const toast = async () => (await p.locator("#toasts .nt b").allInnerTexts()).slice(-1)[0];
const step = async (name, fn) => { try { await fn(); await p.waitForTimeout(400); console.log("✓", name, "→", await toast()); } catch (e) { console.log("✗", name, e.message.split("\n")[0]); await p.screenshot({ path: `${OUT}/w-fail-${name.replace(/\W+/g, "-")}.png` }); } };
await p.goto(SITE);
await p.waitForSelector("#authform");
await p.screenshot({ path: `${OUT}/w-01-auth.png` });
await step("short password rejected", async () => { await p.fill("#a_email", "bea@x.com"); await p.fill("#a_pw", "123"); await p.click("#abtn"); await p.waitForSelector("#aerr:not([hidden])"); });
await step("create account", async () => { await p.fill("#a_pw", "password123"); await p.click("#abtn"); await p.waitForSelector("#j_code"); });
await step("wrong student number", async () => { await p.fill("#j_code", "7KQ-24M"); await p.fill("#j_no", "9999"); await p.click("[data-act=join]"); });
await step("join class", async () => { await p.fill("#j_no", "2026-001"); await p.click("[data-act=join]"); await p.waitForSelector(".rhead"); });
await p.screenshot({ path: `${OUT}/w-02-home.png` });
await step("grades", async () => { await p.click(".rtabs a >> nth=0"); await p.waitForSelector(".big"); });
await p.screenshot({ path: `${OUT}/w-03-grades.png` });
await step("hand in work", async () => { await p.click(".rtabs a >> nth=1"); await p.setInputFiles("[data-up=a1]", { name: "lab3.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") }); await p.waitForTimeout(800); });
await p.screenshot({ path: `${OUT}/w-04-work.png` });
await step("materials", async () => { await p.click(".rtabs a >> nth=2"); await p.waitForSelector(".mfile"); });
await step("chat", async () => { await p.click(".rtabs a >> nth=3"); await p.fill("#msgin", "Okay po Ma'am, thank you!"); await p.keyboard.press("Enter"); await p.waitForTimeout(600); });
await p.screenshot({ path: `${OUT}/w-05-chat.png` });
await step("profile + dark mode", async () => { await p.click(".tabbar a >> nth=2"); await p.click("[data-act=theme]"); });
await step("class cards", async () => { await p.click(".tabbar a >> nth=0"); await p.waitForSelector("a.ccard"); });
await step("new version bar", async () => { await p.route("**/version.json*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"build":"newer"}' })); await p.evaluate(() => dispatchEvent(new Event("focus"))); await p.waitForSelector("#newver"); });
await p.screenshot({ path: `${OUT}/w-06-dark.png` });
console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : "no page errors");
await b.close();
