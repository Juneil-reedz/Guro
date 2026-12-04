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
// End-to-end encryption: keys and sealed chat keys the browser stores, and who is in each chat.
let userKeys = [], chatKeys = [], pinGuard = null;
const convMembers = (conv) => (conv.startsWith("g:") ? ["u1", "u2"] : ["u1", "t1"]);
const keyState = (conv) => {
  const v = Math.max(0, ...chatKeys.filter((k) => k.conv === conv).map((k) => k.version));
  return convMembers(conv).map((uid) => { const uk = userKeys.find((k) => k.user_id === uid); return { user_id: uid, public_key: uk?.public_key || null, key_id: uk?.key_id || null, current_version: v, has_current: !!uk && chatKeys.some((k) => k.conv === conv && k.version === v && k.user_id === uid && k.key_id === uk.key_id), is_member: true }; });
};
const eqv = (u, col) => u.searchParams.get(col)?.replace(/^eq\./, "");
// The server's PIN guard (api/e2ee-pin.js), in miniature: a part for the right PIN only.
const { createHmac } = await import("node:crypto");
const pinMac = (label, part) => createHmac("sha256", "test-pepper").update(`${label}|u1|${part}`).digest("base64");
await p.route("**/api/e2ee-pin", async (route) => {
  const { action, p: part } = JSON.parse(route.request().postData());
  const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (action === "setup") { pinGuard = pinMac("verify", part); return json({ s: pinMac("unlock", part) }); }
  if (pinGuard !== pinMac("verify", part)) return json({ error: "That PIN is wrong. 9 tries left." }, 403);
  return json({ s: pinMac("unlock", part) });
});
// Group chats: one the student will create, and one a classmate invites her to with a link.
let groups = [], gmsgs = [], invited = { id: "g2", class_id: C, name: "Review buddies", owner: "u2", invite_token: "tok-review", created_at: new Date(Date.now() - 86400e3).toISOString() };
let joined = false, paused = false, subs = [], msgs = [{ id: "m1", class_id: C, roster_id: R, sender: "t1", sender_name: "Prof. Santos", from_teacher: true, body: "Hi Bea, please see me after class.", created_at: new Date(Date.now() - 3600e3).toISOString() }];
await p.route("**/*supabase.co/**", async (route) => {
  const u = new URL(route.request().url()), path = u.pathname, m = route.request().method();
  const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (path.includes("/auth/v1/signup") || path.includes("/auth/v1/token")) return json({ access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user });
  if (path.includes("/auth/v1/user")) return json(user);
  if (path.includes("/auth/v1/logout")) return route.fulfill({ status: 204 });
  if (path.endsWith("/rpc/join_class")) { const body = JSON.parse(route.request().postData()); if (body.p_student_no !== "2026-001") return json({ message: "Your student number is not on this class list yet. Ask your teacher to add you." }, 400); joined = true; return json({ class_id: C, code: "IT 213", title: "Data Structures", section: "BSIT 2B", name: "Bea Bautista", approved: true }); }
  if (path.endsWith("/rpc/my_pending")) return json([]);
  if (path.endsWith("/rest/v1/user_keys")) {
    if (m === "POST") { const body = JSON.parse(route.request().postData()); const rows = [].concat(body); userKeys = userKeys.filter((k) => !rows.some((r) => r.user_id === k.user_id)).concat(rows); return json(rows, 201); }
    return json(userKeys.filter((k) => k.user_id === eqv(u, "user_id")));
  }
  if (path.endsWith("/rest/v1/chat_keys")) {
    if (m === "POST") { for (const r of [].concat(JSON.parse(route.request().postData()))) if (!chatKeys.some((k) => k.conv === r.conv && k.version === r.version && k.user_id === r.user_id && k.key_id === r.key_id)) chatKeys.push(r); return json([], 201); }
    return json(chatKeys.filter((k) => ["conv", "user_id", "key_id"].every((c) => !u.searchParams.has(c) || k[c] === eqv(u, c)) && (!u.searchParams.has("version") || String(k.version) === eqv(u, "version"))));
  }
  if (path.endsWith("/rpc/chat_key_state")) return json(keyState(JSON.parse(route.request().postData()).p_conv));
  if (path.endsWith("/rpc/my_chat_key_todo")) return json([]);
  if (path.endsWith("/rest/v1/student_groups")) return json(groups);
  if (path.endsWith("/rest/v1/student_group_messages")) {
    if (m === "POST") { const body = JSON.parse(route.request().postData()); const row = { id: "gm" + (gmsgs.length + 1), sender: "u1", sender_name: "Bautista, Bea", created_at: new Date().toISOString(), ...(Array.isArray(body) ? body[0] : body) }; gmsgs.push(row); return json(row, 201); }
    if (m === "DELETE") { gmsgs = gmsgs.filter((x) => `eq.${x.id}` !== u.searchParams.get("id")); return route.fulfill({ status: 204 }); }
    return json(gmsgs);
  }
  if (path.endsWith("/rpc/create_student_group")) { const body = JSON.parse(route.request().postData()); const g = { id: "g1", class_id: body.p_class, name: body.p_name.trim(), owner: "u1", invite_token: "tok-thesis", created_at: new Date().toISOString() }; groups.push(g); return json(g); }
  if (path.endsWith("/rpc/student_group_invite")) { const body = JSON.parse(route.request().postData()); if (body.p_token !== invited.invite_token) return json({ message: "This invite link no longer works. Ask for a new one." }, 400); return json([{ group_id: invited.id, name: invited.name, class_id: C, class_code: "IT 213", class_title: "Data Structures & Algorithms", members: 3, joined: groups.some((g) => g.id === invited.id) }]); }
  if (path.endsWith("/rpc/join_student_group")) { groups.push(invited); gmsgs.push({ id: "gm-x", group_id: invited.id, sender: "u2", sender_name: "Cruz, Mark", body: "Welcome! Review at the library, 3 PM.", created_at: new Date().toISOString() }); return json(invited.id); }
  if (path.endsWith("/rpc/student_group_members_list")) return json([{ user_id: "u1", name: "Bautista, Bea", is_owner: true, joined_at: new Date().toISOString() }, { user_id: "u2", name: "Cruz, Mark", is_owner: false, joined_at: new Date().toISOString() }]);
  if (path.endsWith("/rpc/reset_student_group_link")) { groups[0].invite_token = "tok-new"; return json("tok-new"); }
  if (path.endsWith("/rpc/leave_student_group")) { const body = JSON.parse(route.request().postData()); groups = groups.filter((g) => g.id !== body.p_group); return route.fulfill({ status: 204 }); }
  if (path.endsWith("/rpc/my_paused_classes")) return json(paused ? [{ class_id: C, code: "IT 213", title: "Data Structures & Algorithms", section: "BSIT 2B", teacher_name: "Prof. Maria Santos", student_no: "2026-001", approved: true }] : []);
  if (path.endsWith("/rest/v1/profiles")) return json(null);
  if (path.endsWith("/rpc/class_photos")) return json([]);
  if (path.endsWith("/rest/v1/roster")) return json(joined && !paused ? [{ id: R, class_id: C, student_no: "2026-001", name: "Bea Bautista", student_user: "u1", approved: true, removed: false }] : []);
  if (path.endsWith("/rest/v1/classes")) return json(paused ? [] : [{ id: C, code: "IT 213", title: "Data Structures & Algorithms", section: "BSIT 2B", schedule: "TTh 10:00–11:30 AM", room: "R-304", color: "#c6402b", teacher_name: "Prof. Maria Santos", chat_locked: false, archived: false }]);
  if (path.endsWith("/rest/v1/posts")) return json([{ id: "p1", class_id: C, title: "Quiz 4 on Thursday", body: "Covers stacks and queues.", files: [{ name: "Stacks.pptx", path: "c1/p1/Stacks.pptx" }], created_at: new Date().toISOString(), deleted: false }]);
  if (path.endsWith("/rest/v1/assignments")) return json([{ id: "a1", class_id: C, title: "Lab 3: Linked lists", instructions: "Upload your .java files as a PDF.", due_at: new Date(Date.now() + 3 * 86400e3).toISOString(), max_score: 50, deleted: false }]);
  if (path.endsWith("/rest/v1/submissions")) { if (m === "POST") { subs = [{ id: "s1", assignment_id: "a1", roster_id: R, class_id: C, files: JSON.parse(route.request().postData()).files || JSON.parse(route.request().postData())[0]?.files, score: null, feedback: "" }]; return json(subs, 201); } return json(subs); }
  if (path.endsWith("/rest/v1/grades")) return json([{ roster_id: R, class_id: C, term: "Midterm", published_at: new Date().toISOString(), data: { term: "Midterm", pct: 88.4, grade: "1.75", pass: 75, comps: [{ name: "Quizzes", w: 30, pct: 85, items: [{ name: "Q1", max: 20, score: 17 }, { name: "Q2", max: 20, score: 17 }] }, { name: "Major exam", w: 70, pct: 90, items: [{ name: "Exam", max: 80, score: 72 }] }], attendance: { P: 9, L: 1, A: 1, E: 0, total: 11 } } }]);
  if (path.endsWith("/rest/v1/messages")) { if (m === "POST") { const body = JSON.parse(route.request().postData()); const row = { id: "m" + (msgs.length + 1), sender: "u1", sender_name: "Bea Bautista", from_teacher: false, created_at: new Date().toISOString(), ...(Array.isArray(body) ? body[0] : body) }; msgs.push(row); return json(row, 201); } return json(msgs); }
  if (path.includes("/storage/v1/object/work")) return json({ Key: "work/x" });
  if (path.includes("/storage/v1/object/materials/")) return route.fulfill({ contentType: "application/octet-stream", body: "Test lesson" });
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
await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
await p.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
await p.click(".mfile");
await p.getByRole("button", { name: "Save for offline in E-Pandu" }).click();
await p.getByText("Saved for offline", { exact: true }).waitFor();
await p.context().setOffline(true);
await p.reload();
await p.getByRole("heading", { name: "Saved materials" }).waitFor();
await p.getByRole("button", { name: "Stacks.pptx", exact: true }).click();
await p.locator("[role=dialog]").getByRole("link", { name: "Save to this device" }).waitFor();
await p.getByRole("button", { name: "Close", exact: true }).click();
await p.locator("#offline-work [data-up=a1]").setInputFiles({ name: "offline-lab.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 offline") });
await p.getByText("Saved on this device · Awaiting delivery").waitFor();
await p.reload();
await p.getByText("Saved on this device · Awaiting delivery").waitFor();
if (subs[0]?.files?.[0]?.name === "offline-lab.pdf") throw new Error("Offline work was marked submitted too early.");
await p.context().setOffline(false);
await p.getByText("Work handed in", { exact: true }).waitFor();
if (subs[0]?.files?.[0]?.name !== "offline-lab.pdf") throw new Error("Queued work did not reach the server.");
await p.reload();
await step("encrypted chat: turn on with a 6-digit PIN", async () => {
  await p.click(".rtabs a >> nth=3"); await p.getByText("Turn on encrypted chat to send messages").waitFor();
  await p.click(".e2eebar [data-act=e2ee]");
  await p.fill("#pin1", "12345"); await p.fill("#pin2", "12345"); await p.click("[data-act=e2eesetup]");
  await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("exactly 6 digits"));
  await p.fill("#pin1", "123456"); await p.fill("#pin2", "123456"); await p.click("[data-act=e2eesetup]");
  await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("Choose a harder PIN"));
  await p.fill("#pin1", "482915"); await p.fill("#pin2", "482916"); await p.click("[data-act=e2eesetup]");
  await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("don't match"));
  await p.fill("#pin2", "482915"); await p.click("[data-act=e2eesetup]"); await p.waitForSelector(".e2ee-note");
  if (userKeys.length !== 1 || JSON.stringify(userKeys).includes("482915")) throw new Error("Keys not stored sealed");
});
await p.screenshot({ path: `${OUT}/w-10-e2ee.png` });
await step("chat", async () => { await p.fill("#msgin", "Okay po Ma'am, thank you!"); await p.keyboard.press("Enter"); await p.waitForTimeout(600); });
await p.screenshot({ path: `${OUT}/w-05-chat.png` });
await step("encrypted chat: the server only gets scrambled text", async () => {
  await p.getByText("Okay po Ma'am, thank you!").waitFor();
  const mine = msgs.filter((x) => x.sender === "u1");
  if (!mine.length || !mine.every((x) => x.body.startsWith("e1.")) || JSON.stringify(msgs).includes("thank you")) throw new Error("A message reached the server unencrypted");
  if (!chatKeys.some((k) => k.conv === "p:r1" && k.user_id === "u1")) throw new Error("No chat key stored");
});
await step("groups: empty state", async () => { await p.click("[data-chat=groups]"); await p.getByText("Study with classmates").waitFor(); });
await step("groups: create and get the invite link", async () => {
  await p.click("[data-act=newgroup]"); await p.fill("#g_name", "  Thesis group "); await p.click("[data-act=gcreate]");
  await p.waitForSelector(".linkbox"); const link = await p.inputValue(".linkbox");
  if (!link.endsWith("#group/tok-thesis")) throw new Error("Wrong invite link: " + link);
  await p.click("[data-act=closesheet]");
});
await step("groups: send a message", async () => { await p.fill("#gmsgin", "Meet at 3?"); await p.keyboard.press("Enter"); await p.getByText("Meet at 3?").waitFor(); if (JSON.stringify(gmsgs).includes("Meet at 3") || !gmsgs[0].body.startsWith("e1.")) throw new Error("Group message reached the server unencrypted"); });
await step("groups: members", async () => { await p.click("[data-act=groupmenu]"); await p.click("[data-act=gmembers]"); await p.getByText("Started the group").waitFor(); await p.waitForSelector("[data-act=gremove]"); await p.click(".sheet .x"); });
await p.screenshot({ path: `${OUT}/w-08-group.png` });
await step("groups: join with a classmate's link", async () => {
  await p.evaluate(() => { location.hash = "group/tok-review"; });
  await p.getByText("Join Review buddies?").waitFor(); await p.click("[data-act=gjoin]");
  await p.getByText("Review at the library, 3 PM.").waitFor();
  if (!(await p.locator(".gtitle").innerText()).includes("Review buddies")) throw new Error("Didn't open the joined group.");
});
await step("groups: a dead link explains itself", async () => { await p.evaluate(() => { location.hash = "group/tok-gone"; }); await p.getByText("This invite link no longer works").waitFor(); });
await step("groups: list shows both", async () => { await p.evaluate(() => { location.hash = "class/c1/chat"; }); await p.click("[data-chat=groups]"); if ((await p.locator(".grow").count()) !== 2) throw new Error("Expected two groups."); });
await p.screenshot({ path: `${OUT}/w-09-groups.png` });
await step("groups: leave", async () => { await p.click(".grow >> nth=0"); await p.click("[data-act=groupmenu]"); await p.click("[data-act=gleave]"); await p.click("[data-act=gleaveok]"); await p.waitForSelector(".grow"); if ((await p.locator(".grow").count()) !== 1) throw new Error("Group not left."); });
await step("profile + dark mode", async () => { await p.click(".tabbar a >> nth=2"); await p.click("[data-act=theme]"); });
await step("class cards", async () => { await p.click(".tabbar a >> nth=0"); await p.waitForSelector("a.ccard"); });
await step("paused class stays listed", async () => {
  paused = true; await p.click("[data-act=refresh] >> nth=0"); await p.waitForSelector(".ccard.paused");
  if (await p.locator("a.ccard").count()) throw new Error("Paused class can still be opened.");
  await p.getByText("has paused this class on E-Pandu").waitFor();
});
await p.screenshot({ path: `${OUT}/w-07-paused.png` });
await step("class comes back after renewal", async () => { paused = false; await p.click("[data-act=refresh] >> nth=0"); await p.waitForSelector("a.ccard"); if (await p.locator(".ccard.paused").count()) throw new Error("Class still paused."); });
await step("new version bar", async () => { await p.route("**/version.json*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"build":"newer"}' })); await p.evaluate(() => dispatchEvent(new Event("focus"))); await p.waitForSelector("#newver"); });
await p.screenshot({ path: `${OUT}/w-06-dark.png` });
await step("encrypted chat: signing in again needs the PIN", async () => {
  await p.click(".tabbar a >> nth=2"); await p.click("[data-act=signout]"); await p.waitForSelector("#a_email");
  await p.click("[data-mode=in]"); await p.fill("#a_email", "bea@x.com"); await p.fill("#a_pw", "password123"); await p.click("#abtn"); await p.waitForSelector("a.ccard");
  await p.evaluate(() => { location.hash = "class/c1/chat"; }); await p.click("[data-chat=teacher]");
  await p.getByText("Unlock your messages on this device").waitFor();
  if (await p.getByText("Okay po Ma'am, thank you!").count()) throw new Error("Message readable before unlocking");
  await p.click(".e2eebar [data-act=e2ee]"); await p.fill("#pin", "111111"); await p.click("[data-act=e2eeunlock]");
  await p.waitForFunction(() => document.querySelector("#toasts")?.innerText.includes("PIN is wrong"));
  await p.fill("#pin", "482915"); await p.click("[data-act=e2eeunlock]");
  await p.getByText("Okay po Ma'am, thank you!").waitFor();
});
console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : "no page errors");
await b.close();
