// Runs api/notify.js against a pretend Supabase, capturing the notifications it would send.
import webpush from "web-push";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.VAPID_PRIVATE_KEY = JSON.parse((await import("node:fs")).readFileSync("/tmp/vapid.json")).privateKey;
const sent = []; webpush.sendNotification = async (sub, payload) => { sent.push({ to: sub.endpoint, ...JSON.parse(payload) }); };
const db = {
  classes: [{ id: "c1", code: "IT 213", title: "Data Structures", teacher_name: "Prof. Maria Santos", live_url: "https://meet.jit.si/Guro-IT213-x", live_title: "Online class", live_since: "2026-11-30T01:00:00Z" }],
  roster: [{ id: "r1", class_id: "c1", student_user: "u1", approved: true, removed: false, joined_at: "j" }, { id: "r2", class_id: "c1", student_user: "u2", approved: true, removed: false }, { id: "r3", class_id: "c1", student_user: "u3", approved: false, removed: false }],
  messages: [{ id: "m1", class_id: "c1", roster_id: null, sender: "u1", sender_name: "Bea", from_teacher: false, body: "Anyone done?", deleted: false }, { id: "m2", class_id: "c1", roster_id: "r2", sender: "t", sender_name: "Prof", from_teacher: true, body: "See me after class", deleted: false }, { id: "m3", class_id: "c1", roster_id: "r2", sender: "t", sender_name: "Prof", from_teacher: true, body: "e1.1.AAAAAAAAAAAAAAAA.c2VjcmV0IHN0dWZm", deleted: false }],
  posts: [{ id: "p1", class_id: "c1", title: "Quiz on Thursday", body: "Covers stacks", deleted: false }],
  push_subs: [{ endpoint: "phone-u1", user_id: "u1", p256dh: "x", auth: "y" }, { endpoint: "phone-u2", user_id: "u2", p256dh: "x", auth: "y" }, { endpoint: "phone-u3", user_id: "u3", p256dh: "x", auth: "y" }],
  push_sent: [],
};
globalThis.fetch = async (url, opt = {}) => {
  const u = new URL(url), table = u.pathname.split("/rest/v1/")[1];
  let rows = [...(db[table] || [])];
  for (const [k, v] of u.searchParams) {
    if (k === "select" || k === "limit") continue;
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter((r) => op === "eq" ? String(r[k]) === val : op === "in" ? val.replace(/[()]/g, "").split(",").includes(String(r[k])) : op === "not" ? r[k] !== null && r[k] !== undefined : true);
  }
  if ((opt.method || "GET") === "POST") { const b = JSON.parse(opt.body); const row = Array.isArray(b) ? b[0] : b; if (table === "push_sent" && db.push_sent.some((x) => x.key === row.key)) return new Response(JSON.stringify({ code: "23505", message: "duplicate" }), { status: 409, headers: { "content-type": "application/json" } }); db[table].push(row); rows = [row]; }
  const single = (new Headers(opt.headers).get("accept") || "").includes("vnd.pgrst.object");
  return new Response(JSON.stringify(single ? rows[0] ?? null : rows), { status: 200, headers: { "content-type": "application/json" } });
};
const { default: handler } = await import("../api/notify.js");
const call = (body) => new Promise((ok) => handler({ method: "POST", body }, { status(c) { this.c = c; return this; }, json(j) { ok({ status: this.c, ...j }); } }));
const show = (label, r) => { console.log(label, JSON.stringify(r), "→", sent.splice(0).map((x) => `${x.to}: ${x.title} | ${x.body}`).join(" ; ") || "(none)"); };
show("class chat from Bea:", await call({ type: "message", id: "m1" }));
show("teacher private msg to Mark:", await call({ type: "message", id: "m2" }));
// Encrypted messages: the notification never shows the scrambled text, only that there is a message.
{ await call({ type: "message", id: "m3" }); const got = sent.splice(0); if (!got.length || got.some((x) => x.body !== "New message" || x.body.includes("e1."))) { console.log("FAIL: encrypted message notification", JSON.stringify(got)); process.exitCode = 1; } else console.log("encrypted message → New message"); }
show("announcement:", await call({ type: "post", id: "p1" }));
show("same announcement again:", await call({ type: "post", id: "p1" }));
show("live class:", await call({ type: "live", id: "c1" }));
show("approved:", await call({ type: "approved", id: "r1" }));
