// Sends phone notifications to students. Supabase calls this (see notify_students() in supabase/schema.sql)
// whenever a message, announcement, assignment, grade, live class or approval happens. It reads the details
// itself with the secret key, so a caller can't make up what a notification says, and each goes out once.
//
// Needs these in Vercel → Settings → Environment Variables:
//   SUPABASE_SERVICE_ROLE_KEY  the secret key from Supabase → Project Settings → API Keys
//   VAPID_PRIVATE_KEY          the private notification key (the public one is in src/shared/config.js)
import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, VAPID_PUBLIC, FEEDBACK_EMAIL } from "../src/shared/config.js";
import { isEncrypted } from "../src/shared/e2ee.js";

const cut = (s, n = 120) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY, vapid = process.env.VAPID_PRIVATE_KEY;
  if (!key || !vapid) return res.status(503).json({ error: "Notifications aren't set up yet." });
  webpush.setVapidDetails("mailto:" + FEEDBACK_EMAIL, VAPID_PUBLIC, vapid);
  const sb = createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  try {
    const n = await build(sb, body);
    if (!n || !n.users.length) return res.status(200).json({ sent: 0 });
    const { data: fresh } = await sb.from("push_sent").insert({ key: n.key }).select();
    if (!fresh?.length) return res.status(200).json({ sent: 0, already: true });
    const { data: subs } = await sb.from("push_subs").select("*").in("user_id", [...new Set(n.users)]);
    let sent = 0;
    await Promise.all((subs || []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.tag }), { TTL: 86400 });
        sent++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await sb.from("push_subs").delete().eq("endpoint", s.endpoint);
      }
    }));
    // Now and then, forget notifications older than 30 days so the list stays small.
    if (Math.random() < 0.02) await sb.from("push_sent").delete().lt("sent_at", new Date(Date.now() - 30 * 86400000).toISOString());
    return res.status(200).json({ sent });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}

// Who should hear about it, and what the notification says.
async function build(sb, b) {
  const students = async (classId, except) => {
    const { data } = await sb.from("roster").select("student_user").eq("class_id", classId).eq("approved", true).eq("removed", false).not("student_user", "is", null);
    return (data || []).map((r) => r.student_user).filter((u) => u && u !== except);
  };
  const cls = async (id) => (await sb.from("classes").select("id, code, title, teacher_name, live_url, live_title, live_since").eq("id", id).single()).data;

  if (b.type === "message") {
    const { data: m } = await sb.from("messages").select("*").eq("id", b.id).single();
    if (!m || m.deleted) return null;
    const c = await cls(m.class_id);
    let users = [];
    if (m.roster_id) { if (m.from_teacher) { const { data: r } = await sb.from("roster").select("student_user, approved").eq("id", m.roster_id).single(); if (r?.approved && r.student_user) users = [r.student_user]; } }
    else users = await students(m.class_id, m.sender);
    const who = m.from_teacher ? c.teacher_name || "Your teacher" : m.sender_name || "A classmate";
    return { key: "message:" + m.id, users, title: m.roster_id ? who : `${who} · ${c.code} class chat`, body: isEncrypted(m.body) ? "New message" : cut(m.body), url: `/#class/${c.id}/chat`, tag: `chat-${c.id}-${m.roster_id || "class"}` };
  }
  if (b.type === "post") {
    const { data: p } = await sb.from("posts").select("*").eq("id", b.id).single();
    if (!p || p.deleted) return null;
    const c = await cls(p.class_id);
    return { key: "post:" + p.id, users: await students(p.class_id), title: `${c.code}: ${cut(p.title, 60)}`, body: cut(p.body || `${c.teacher_name || "Your teacher"} posted an announcement.`), url: `/#class/${c.id}/materials`, tag: "post-" + p.id };
  }
  if (b.type === "assignment") {
    const { data: a } = await sb.from("assignments").select("*").eq("id", b.id).single();
    if (!a || a.deleted) return null;
    const c = await cls(a.class_id);
    const due = a.due_at ? ", due " + new Date(a.due_at).toLocaleString("en-PH", { timeZone: "Asia/Manila", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    return { key: "assignment:" + a.id, users: await students(a.class_id), title: `New work in ${c.code}`, body: cut(a.title + due), url: `/#class/${c.id}/work`, tag: "asg-" + a.id };
  }
  if (b.type === "grade") {
    const { data: g } = await sb.from("grades").select("roster_id, class_id, term, published_at, roster:roster_id(student_user, approved)").eq("roster_id", b.roster_id).eq("term", b.term).single();
    if (!g?.roster?.approved || !g.roster.student_user) return null;
    const c = await cls(g.class_id);
    return { key: `grade:${g.roster_id}:${g.term}:${g.published_at}`, users: [g.roster.student_user], title: `${c.code}: your ${g.term} grade is out`, body: `${c.teacher_name || "Your teacher"} published your ${g.term.toLowerCase()} grade. Tap to see it.`, url: `/#class/${c.id}/grades`, tag: `grade-${c.id}` };
  }
  if (b.type === "live") {
    const c = await cls(b.id);
    if (!c?.live_url) return null;
    return { key: `live:${c.id}:${c.live_since}`, users: await students(c.id), title: `${c.code} is live now`, body: `${c.teacher_name || "Your teacher"} started ${c.live_title ? `"${cut(c.live_title, 50)}"` : "a class meeting"}. Tap to join.`, url: `/#class/${c.id}/grades`, tag: "live-" + c.id };
  }
  if (b.type === "approved") {
    const { data: r } = await sb.from("roster").select("id, class_id, student_user, approved, joined_at").eq("id", b.id).single();
    if (!r?.approved || !r.student_user) return null;
    const c = await cls(r.class_id);
    return { key: `approved:${r.id}:${r.joined_at}`, users: [r.student_user], title: `You're in ${c.code}`, body: `${c.teacher_name || "Your teacher"} approved you for ${c.title}.`, url: `/#class/${c.id}/grades`, tag: "approved-" + r.id };
  }
  return null;
}
