// The teacher's account, subscription and sync with the cloud (Supabase).
// E-Pandu works offline; this runs whenever the computer is online.

import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_KEY, STUDENT_SITE } from "./shared/config.js";
import { call, D, all, byId, save, saveMany, kv, kvSet } from "./db.js";
import { snapshot, attendanceOf } from "./grades.js";
import { days1, hm } from "./ui.js";
import { createKeyring, pinService } from "./shared/keyring.js";
import { isEncrypted } from "./shared/e2ee.js";

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "guro-teacher-auth" } });

export const SYNC = { state: "idle", last: null, error: "", pending: 0, listeners: new Set() };

// ---------- end-to-end encryption ----------
// Messages are encrypted on this computer just before they're sent, and decrypted as they arrive, so the
// server only ever holds scrambled text. Messages are kept readable in E-Pandu's records on this computer.
// E2EE.state: "ready", "setup" (never set up), "recover" (needs the PIN on this computer), "error", or null.
export const E2EE = { state: null };
let ring = null;
export function keyring() {
  const id = kv("account")?.userId;
  if (!id || id === "dev") return null;
  if (ring?.uid !== id) { ring = createKeyring({ sb, userId: id, pin: pinService(new URL("api/e2ee-pin", STUDENT_SITE).href) }); ring.uid = id; E2EE.state = null; }
  return ring;
}
export async function e2eeStatus() {
  const r = keyring();
  E2EE.state = r ? await r.status().catch(() => "error") : null;
  return E2EE.state;
}
export async function e2eeSetup(pin) { await keyring().setup(pin); E2EE.state = "ready"; await reopenLocked(); }
export async function e2eeRecover(pin) { await keyring().recover(pin); E2EE.state = "ready"; await reopenLocked(); }
const convOf = (m) => (m.studentId ? "p:" + m.studentId : "c:" + m.classId);
// Messages that arrived before this computer could read them: try again now.
async function reopenLocked() {
  const r = keyring();
  if (!r?.ready) return;
  const opened = [];
  for (const m of all("messages").filter((x) => x.locked && x.cipher)) {
    const text = await r.decrypt(m.cipher, convOf(m));
    if (text !== null) opened.push({ ...m, body: text, locked: false });
  }
  if (opened.length) await saveMany("messages", opened, { sync: false });
}
const emit = () => SYNC.listeners.forEach((f) => f(SYNC));

function friendly(e) {
  const m = (e?.message || String(e || "")).toLowerCase();
  if (m.includes("failed to fetch") || m.includes("network") || m.includes("load failed")) return "offline";
  if (m.includes("row-level security") || m.includes("violates row-level")) return "expired";
  return null;
}

/* ---------- account ---------- */

export function accountActive(acc = kv("account")) {
  if (!acc) return false;
  const now = Date.now();
  return acc.complimentary === true || trialActive(acc, now) || Date.parse(acc.paidUntil) > now || Date.parse(acc.polarTrialEnds) > now;
}
export const trialActive = (acc, now = Date.now()) => Boolean(acc?.plan !== "free" && acc?.trialStartedAt && Date.parse(acc.trialEnds) > now);
// Every teacher gets the free trial at sign-up without a card. A teacher who subscribes during it has a card saved,
// and Polar holds the first charge until the trial ends.
export const cardTrial = (acc, now = Date.now()) => Date.parse(acc?.polarTrialEnds) > now;
export function daysLeft(acc = kv("account")) {
  if (!acc) return null;
  const end = Math.max(acc.trialStartedAt && acc.plan !== "free" ? Date.parse(acc.trialEnds) || 0 : 0, Date.parse(acc.paidUntil) || 0);
  if (!end) return null;
  return Math.ceil((end - Date.now()) / 86400000);
}

function toAccount(row, email) {
  const paidUntil = [row.paid_until, row.polar_paid_until].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;
  const plan = Date.parse(row.polar_paid_until) > Date.now() ? "paid" : row.plan;
  return { userId: row.id, email: row.email || email, name: row.name, school: row.school, plan, trialStartedAt: row.trial_started_at, trialEnds: row.trial_ends, polarTrialEnds: row.polar_trial_ends, trialCancels: row.polar_trial_cancels, complimentary: row.complimentary === true, paidUntil, polarPaidUntil: row.polar_paid_until, polarCustomer: Boolean(row.polar_customer_id), checkedAt: new Date().toISOString() };
}

export async function polarBilling(manage = false, upgrade = false) {
  const { data, error } = await sb.auth.getSession();
  if (error || !data.session) throw new Error("Sign in to E-Pandu again to open billing.");
  const endpoint = new URL("/api/polar-checkout", STUDENT_SITE);
  if (manage) endpoint.searchParams.set("action", "manage");
  else if (upgrade) endpoint.searchParams.set("action", "upgrade");
  const response = await fetch(endpoint, { method: "POST", headers: { Authorization: "Bearer " + data.session.access_token } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Couldn't open online billing.");
  const url = new URL(result.url);
  if (url.protocol !== "https:" || !(url.hostname === "polar.sh" || url.hostname.endsWith(".polar.sh"))) {
    throw new Error("Polar returned an unexpected billing address.");
  }
  return url.href;
}

async function claimComputer(userId) {
  const owner = kv("owner");
  const hasData = (D.docs.classes || []).length > 0;
  if (owner && owner !== userId && hasData) {
    await sb.auth.signOut();
    throw new Error("This computer's E-Pandu records belong to another teacher account. Sign in with that account.");
  }
  await kvSet("owner", userId);
}

// Links in emails open the student website, which tells a teacher to come back to the app.
const TEACHER_LINK = STUDENT_SITE.replace(/\/?$/, "/") + "?for=teacher";
const authError = (e) => {
  const m = e?.message || String(e);
  if (m === "Invalid login credentials") return new Error("The email or password is wrong.");
  if (/rate limit/i.test(m)) return new Error("Too many emails were sent just now. Wait a few minutes and try again.");
  if (/not confirmed/i.test(m)) return Object.assign(new Error("Confirm your email first: open the link we sent you, then sign in here."), { unconfirmed: true });
  return e;
};

export async function signUp({ email, password, name, school }) {
  const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name, school }, emailRedirectTo: TEACHER_LINK } });
  if (error) throw authError(error);
  // Email confirmation is on: the account exists but can't be used until the link is opened.
  if (!data.session) return { pending: true, email };
  await claimComputer(data.user.id);
  const { data: row, error: e2 } = await sb.rpc("ensure_teacher", { p_name: name, p_school: school });
  if (e2) throw e2;
  await kvSet("account", toAccount(row, email));
  return kv("account");
}

export async function signIn({ email, password }) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw authError(error);
  await claimComputer(data.user.id);
  const meta = data.user.user_metadata || {};
  const { data: row, error: e2 } = await sb.rpc("ensure_teacher", { p_name: kv("account")?.name || meta.name || "", p_school: kv("account")?.school || meta.school || "" });
  if (e2) throw e2;
  await kvSet("account", toAccount(row, email));
  return kv("account");
}

export async function signOut() {
  try { await sb.auth.signOut(); } catch { /* offline: the local sign-out below is enough */ }
  await ring?.forget(); ring = null; E2EE.state = null;
  await kvSet("account", null);
}

export async function resetPassword(email) {
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: TEACHER_LINK });
  if (error) throw authError(error);
}

export async function resendConfirmation(email) {
  const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: TEACHER_LINK } });
  if (error) throw /seconds/i.test(error.message) ? new Error("Wait a minute before asking for another email.") : authError(error);
}

export async function refreshAccount() {
  const { data: s } = await sb.auth.getSession();
  if (!s.session) return null;
  const { data, error } = await sb.from("teachers").select("*").eq("id", s.session.user.id).maybeSingle();
  if (error) throw error;
  if (data) await kvSet("account", { ...kv("account"), ...toAccount(data, s.session.user.email) });
  return kv("account");
}

export async function updateProfile(name, school) {
  const { data, error } = await sb.rpc("ensure_teacher", { p_name: name, p_school: school });
  if (error) throw error;
  await kvSet("account", { ...kv("account"), ...toAccount(data) });
}

export async function sendFeedback(kind, body, app) {
  const { data: s } = await sb.auth.getSession();
  if (!s.session) throw new Error("Sign in again to send this.");
  const { error } = await sb.from("feedback").insert({ sender: s.session.user.id, email: s.session.user.email, kind, body, app });
  if (error) throw error;
  emailFeedback(kind, body, app, s.session.user.email);
}

// Also email it to the administrator through Web3Forms when the build has a key. It's already saved
// on /admin, so a failed email is not an error for the teacher.
const WEB3FORMS_KEY = import.meta.env.VITE_WEB3FORMS_KEY || "";
async function emailFeedback(kind, body, app, email) {
  if (!WEB3FORMS_KEY) return;
  const a = kv("account") || {};
  const who = [a.name, a.school].filter(Boolean).join(", ") || email;
  try {
    await fetch("https://api.web3forms.com/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        access_key: WEB3FORMS_KEY,
        subject: kind === "Payment" ? `E-Pandu payment from ${who}` : `E-Pandu ${String(kind).toLowerCase()} from ${who}`,
        from_name: "E-Pandu",
        email,
        replyto: email,
        Kind: kind,
        Teacher: who,
        Plan: a.complimentary ? "Complimentary" : a.plan === "trial" ? `Free trial until ${(a.trialEnds || "").slice(0, 10)}` : a.plan === "paid" ? `Paid until ${(a.paidUntil || "").slice(0, 10)}` : a.plan === "free" ? "Basic" : a.plan || "",
        Version: app || "",
        message: body,
      }),
    });
  } catch { /* offline or blocked: it's still on /admin */ }
}

/* ---------- sync ---------- */

const ORDER = ["classes", "students", "posts", "assignments", "submissions", "messages"];

function b64ToBlob(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr]);
}
const safeName = (n) => n.replace(/[^\w.\- ()]+/g, "_");

// Upload a post's or an assignment's files to the class materials once, and remember where they went.
async function pushPostFiles(post, coll = "posts") {
  let changed = false;
  const files = [];
  for (const f of post.files || []) {
    if (f.remote || !f.path) { files.push(f); continue; }
    const b64 = await call("read_file", { path: f.path });
    const remote = `${post.classId}/${post.id}/${safeName(f.name)}`;
    const { error } = await sb.storage.from("materials").upload(remote, b64ToBlob(b64), { upsert: true });
    if (error) throw error;
    files.push({ ...f, remote });
    changed = true;
  }
  if (changed) await save(coll, { ...post, files }, { sync: false });
  return files;
}

const row = {
  classes: (c) => ({ id: c.id, code: c.code || "", title: c.title || "", section: c.section || "", schedule: `${days1(c.days)} ${hm(c.start)}–${hm(c.end)}`.trim(), room: c.room || "", color: c.color || "#24574b", term_label: c.termLabel || "", teacher_name: kv("account")?.name || "", teacher_avatar: kv("account")?.photo || "", live_url: c.liveUrl || "", live_title: c.liveTitle || "", live_since: c.liveUrl ? c.liveSince || null : null, join_code: c.joinCode, chat_locked: !!c.chatLocked, archived: !!(c.archived || c._deleted) }),
  students: (s) => ({ id: s.id, class_id: s.classId, student_no: s.no, name: `${s.first} ${s.last}`.trim(), removed: !!s._deleted }),
  assignments: (a) => ({ id: a.id, class_id: a.classId, title: a.title, instructions: a.instructions || "", due_at: a.due ? new Date(a.due).toISOString() : null, max_score: +a.max || 100, term: a.term || "", files: (a.files || []).filter((f) => f.remote).map((f) => ({ name: f.name, size: f.size, path: f.remote })), deleted: !!a._deleted }),
};

export const classShared = (id) => !!id && (byId("classes", id)?.cloudShared === true || kv("sharedClasses", []).includes(id));

async function loadPreviouslyShared(userId) {
  if (kv("sharedClassesOwner") === userId) return;
  const ids = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await sb.from("classes").select("id").eq("teacher_id", userId).order("id").range(offset, offset + 499);
    if (error) throw error;
    ids.push(...data.map(({ id }) => id));
    if (data.length < 500) break;
  }
  await kvSet("sharedClasses", ids);
  await kvSet("sharedClassesOwner", userId);
}

async function push() {
  const dirty = (await call("dirty")).filter(({ coll, doc }) =>
    coll === "classes" ? !doc.deleting && (doc.cloudShared || classShared(doc.id)) : classShared(doc.classId) && !byId("classes", doc.classId)?.deleting);
  SYNC.pending = dirty.length;
  const by = {};
  for (const d of dirty) (by[d.coll] = by[d.coll] || []).push(d.doc);
  const cleaned = [];
  const done = (coll, docs) => docs.forEach((d) => cleaned.push({ coll, id: d.id, updated: d._updated }));
  for (const coll of ORDER) {
    const docs = by[coll];
    if (!docs?.length) continue;
    if (coll === "assignments") for (const a of docs) if (!a._deleted && (a.files || []).some((f) => !f.remote)) a.files = await pushPostFiles(a, "assignments");
    if (coll === "classes" || coll === "students" || coll === "assignments") {
      const { error } = await sb.from(coll === "students" ? "roster" : coll).upsert(docs.map(row[coll]));
      if (error) throw error;
    } else if (coll === "posts") {
      for (const p of docs) {
        const files = p._deleted ? p.files || [] : await pushPostFiles(p);
        const { error } = await sb.from("posts").upsert({ id: p.id, class_id: p.classId, title: p.title || "", body: p.body || "", files: files.map((f) => ({ name: f.name, size: f.size, path: f.remote })), created_at: p.created, deleted: !!p._deleted });
        if (error) throw error;
      }
    } else if (coll === "submissions") {
      for (const s of docs) {
        const { error } = await sb.from("submissions").update({ score: s.score === "" ? null : s.score, feedback: s.feedback || "" }).eq("id", s.id);
        if (error) throw error;
      }
    } else if (coll === "messages") {
      // Messages wait on this computer until encrypted chat is unlocked here.
      if (E2EE.state !== "ready") continue;
      const r = keyring();
      // New messages from the teacher, then edits and deletes of messages already sent.
      const fresh = docs.filter((m) => m.fromTeacher && !m._deleted && !m.remote && !m.deleted);
      if (fresh.length) {
        const rows = [];
        for (const m of fresh) rows.push({ id: m.id, class_id: m.classId, roster_id: m.studentId || null, sender_name: m.senderName || "", body: await r.encrypt(m.body, convOf(m)), reply_to: m.replyTo || null, forwarded: !!m.forwarded });
        const { error } = await sb.from("messages").upsert(rows, { ignoreDuplicates: true });
        if (error) throw error;
        await saveMany("messages", fresh.map((m) => ({ ...m, remote: true })), { sync: false });
      }
      for (const m of docs.filter((m) => m.remote && m.deleted && !m.deletedSent)) {
        const { error } = await sb.from("messages").update({ deleted: true }).eq("id", m.id);
        if (error && !/deleted/i.test(error.message)) throw error;
        await save("messages", { ...m, deletedSent: true }, { sync: false });
      }
      for (const m of docs.filter((m) => m.remote && m.fromTeacher && !m.deleted && m.editPending)) {
        const { error } = await sb.from("messages").update({ body: await r.encrypt(m.body, convOf(m)) }).eq("id", m.id);
        if (error) throw error;
        await save("messages", { ...m, editPending: false }, { sync: false });
      }
      for (const m of docs.filter((m) => m._deleted)) await sb.from("messages").delete().eq("id", m.id);
    }
    done(coll, docs);
  }
  if (cleaned.length) await call("clean", { items: cleaned });
  for (const c of cleaned) { const d = byId(c.coll, c.id); if (d) d._dirty = false; }
}

/** Grades the teacher asked to publish (or hide) are sent after everything else is in the cloud. */
async function publishPending() {
  for (const cls of all("classes")) {
    if (cls.deleting || !classShared(cls.id)) continue;
    const pend = cls.pending || {};
    if (!Object.keys(pend).length) continue;
    const published = { ...(cls.published || {}) };
    for (const [term, what] of Object.entries(pend)) {
      if (what === "hide") {
        const { error } = await sb.from("grades").delete().eq("class_id", cls.id).eq("term", term);
        if (error) throw error;
        delete published[term];
      } else {
        const sc = byId("scores", cls.id)?.s || {};
        const att = byId("attendance", cls.id);
        const rows = all("students").filter((s) => s.classId === cls.id).map((s) => ({ roster_id: s.id, class_id: cls.id, term, data: snapshot(cls, term, sc[s.id] || {}, attendanceOf(att, s.id)), published_at: new Date().toISOString() }));
        if (rows.length) { const { error } = await sb.from("grades").upsert(rows); if (error) throw error; }
        published[term] = new Date().toISOString();
      }
    }
    await save("classes", { ...cls, pending: {}, published }, { sync: false });
  }
}

async function pull() {
  const ids = all("classes").filter((c) => !c.archived && classShared(c.id)).map((c) => c.id);
  if (!ids.length) return { messages: 0, submissions: 0 };
  const cur = kv("cursor", {}) || {};
  // Who has joined on the student app, and who is waiting for the teacher's approval.
  const { data: roster, error: e1 } = await sb.from("roster").select("id, student_user, student_email, joined_at, approved").in("class_id", ids);
  if (e1) throw e1;
  const joinedNow = [], newPending = [];
  for (const r of roster || []) {
    const s = byId("students", r.id);
    if (!s) continue;
    const joined = !!r.student_user && r.approved, pending = !!r.student_user && !r.approved, email = r.student_email || "";
    if (!!s.joined !== joined || !!s.pending !== pending || (s.joinedEmail || "") !== email || (s.userId || null) !== (r.student_user || null)) {
      joinedNow.push({ ...s, joined, pending, joinedEmail: email, joinedAt: r.joined_at, userId: r.student_user || null });
      if (pending && !s.pending) newPending.push(s);
    }
  }
  if (joinedNow.length) await saveMany("students", joinedNow, { sync: false });
  // Photos students added on the student app: only the ones that changed since the last check.
  if ((roster || []).some((r) => r.student_user)) {
    const { data: pics } = await sb.rpc("teacher_student_photos", { p_since: cur.photos || null });
    const changed = [];
    for (const x of pics || []) { const s = byId("students", x.roster_id); if (s && (s.photo || "") !== (x.avatar || "")) changed.push({ ...s, photo: x.avatar || "" }); }
    if (changed.length) await saveMany("students", changed, { sync: false });
    const latest = (pics || []).map((x) => x.updated_at).filter(Boolean).sort().pop();
    if (latest) cur.photos = latest;
  }
  // New messages.
  // New, edited and deleted messages since the last check.
  const { data: msgs, error: e2 } = await sb.from("messages").select("*").in("class_id", ids).gt("updated_at", cur.msgs2 || "1970-01-01").order("updated_at").limit(1000);
  if (e2) throw e2;
  const fresh = [], changed = [], r = E2EE.state === "ready" ? keyring() : null;
  for (const m of msgs || []) {
    const old = byId("messages", m.id);
    if (old && (old.editPending || (old.deleted && !old.deletedSent))) continue; // a change made here that hasn't been sent yet wins
    const conv = m.roster_id ? "p:" + m.roster_id : "c:" + m.class_id;
    let body = m.body, cipher = null, locked = false, replyBody = m.reply_body;
    if (isEncrypted(m.body)) { cipher = m.body; const text = r ? await r.decrypt(m.body, conv) : null; locked = text === null; body = text ?? ""; }
    if (isEncrypted(replyBody)) replyBody = (r ? await r.decrypt(replyBody, conv) : null) ?? "Encrypted message";
    const doc = { ...(old || {}), id: m.id, classId: m.class_id, studentId: m.roster_id, body, cipher, locked, fromTeacher: m.from_teacher, senderName: m.sender_name, createdAt: m.created_at, sender: m.sender, replyTo: m.reply_to, replyName: m.reply_name, replyBody, editedAt: m.edited_at, deleted: m.deleted, forwarded: m.forwarded, remote: true, read: old ? old.read : m.from_teacher };
    if (!old) fresh.push(doc); else if ((old.cipher || old.body) !== m.body || !!old.deleted !== !!m.deleted || old.editedAt !== m.edited_at || !old.remote) changed.push(doc);
  }
  if (fresh.length || changed.length) await saveMany("messages", [...fresh, ...changed], { sync: false });
  if (msgs?.length) cur.msgs2 = msgs[msgs.length - 1].updated_at;
  // Work handed in.
  const { data: subs, error: e3 } = await sb.from("submissions").select("*").in("class_id", ids).gt("updated_at", cur.submissions || "1970-01-01").order("updated_at").limit(1000);
  if (e3) throw e3;
  const incoming = (subs || []).filter((s) => !byId("submissions", s.id)?._dirty).map((s) => ({ id: s.id, classId: s.class_id, assignmentId: s.assignment_id, studentId: s.roster_id, files: s.files || [], note: s.note, submittedAt: s.submitted_at, score: s.score, feedback: s.feedback, seen: byId("submissions", s.id)?.seen && byId("submissions", s.id)?.submittedAt === s.submitted_at }));
  if (incoming.length) await saveMany("submissions", incoming, { sync: false });
  if (subs?.length) cur.submissions = subs[subs.length - 1].updated_at;
  await kvSet("cursor", cur);
  return { messages: fresh.filter((m) => !m.fromTeacher).length, submissions: incoming.filter((s) => !s.seen).length, pending: newPending };
}

let running = null;
export function syncNow() {
  if (running) return running;
  running = (async () => {
    SYNC.state = "syncing"; SYNC.error = ""; emit();
    try {
      const { data: s } = await sb.auth.getSession();
      if (!s.session) { SYNC.state = "signedout"; return null; }
      await refreshAccount();
      if (kv("account")?.userId !== s.session.user.id || !accountActive()) {
        SYNC.state = "basic"; SYNC.pending = 0; return null;
      }
      await loadPreviouslyShared(s.session.user.id);
      if (E2EE.state !== "ready") await e2eeStatus();
      await push();
      await publishPending();
      const got = await pull();
      // Share chat keys with students who turned on encrypted chat since, and open messages that waited for a key.
      if (E2EE.state === "ready") { await keyring().shareAll().catch(() => {}); await reopenLocked(); }
      SYNC.state = "ok"; SYNC.last = new Date().toISOString(); SYNC.pending = 0;
      await kvSet("lastSync", SYNC.last);
      return got;
    } catch (e) {
      const k = friendly(e);
      SYNC.state = k || "error";
      SYNC.error = k === "offline" ? "" : k === "expired" ? "Your subscription has ended, so changes can't be sent to students." : e?.message || String(e);
      SYNC.pending = (await call("dirty").catch(() => [])).filter(({ coll, doc }) => classShared(coll === "classes" ? doc.id : doc.classId)).length;
      return null;
    } finally {
      running = null;
      emit();
    }
  })();
  return running;
}

// Unlink the student-app account from a student, e.g. when someone else joined with their number.
export async function disconnectStudent(id) {
  const { error } = await sb.from("roster").update({ student_user: null, student_email: "", joined_at: null, approved: false }).eq("id", id);
  if (error) throw friendly(error) === "offline" ? new Error("You need internet to do this.") : error;
  const s = byId("students", id);
  if (s) await save("students", { ...s, joined: false, pending: false, joinedEmail: "", joinedAt: null, photo: "" }, { sync: false });
}

// Change the account password (the student website handles "forgot password" links).
export async function changePassword(pw) {
  const { error } = await sb.auth.updateUser({ password: pw });
  if (error) throw /different from the old/i.test(error.message) ? new Error("Choose a password different from your old one.") : friendly(error) === "offline" ? new Error("You need internet to change your password.") : error;
}

// Let a student who joined with the class code see the class.
export async function approveStudents(ids) {
  const { error } = await sb.from("roster").update({ approved: true }).in("id", ids);
  if (error) throw friendly(error) === "offline" ? new Error("You need internet to approve students.") : friendly(error) === "expired" ? new Error("Your subscription has ended, so you can't approve students.") : error;
  await saveMany("students", ids.map((id) => byId("students", id)).filter(Boolean).map((s) => ({ ...s, joined: true, pending: false })), { sync: false });
}

export async function fileUrl(bucket, path) {
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

export async function downloadTo(bucket, path, folder, name) {
  const { data, error } = await sb.storage.from(bucket).download(path);
  if (error) throw error;
  const buf = new Uint8Array(await data.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return call("save_bytes", { folder, name, b64: btoa(bin) });
}

export async function deleteRemoteFiles(bucket, paths) {
  if (!paths.length) return;
  const { error } = await sb.storage.from(bucket).remove(paths);
  if (error) throw error;
}

async function classStoragePaths(bucket, classId) {
  const paths = [];
  const folders = [classId];
  for (let index = 0; index < folders.length; index++) {
    const prefix = folders[index];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw error;
      for (const entry of data) {
        const path = `${prefix}/${entry.name}`;
        if (entry.id) paths.push(path);
        else folders.push(path);
      }
      if (data.length < 100) break;
    }
  }
  return paths;
}

export async function deleteSharedClass(cls) {
  if (!cls.deleting || !cls.archived) throw new Error("Confirm deletion of the archived class first.");
  if (!classShared(cls.id) && (cls.cloudShared === false || kv("sharedClassesOwner") === kv("account")?.userId)) return;
  // A pending deletion is excluded from new pushes. Let a push already in progress finish first.
  await running;
  if (!navigator.onLine) throw new Error("Connect to the internet to delete this class from the student website.");
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.id !== kv("account")?.userId) throw new Error("Sign in again to remove the online copy of this class.");
  const { data: remote, error } = await sb.from("classes").select("id,archived").eq("id", cls.id).eq("teacher_id", session.user.id).maybeSingle();
  if (error) throw error;
  if (!remote) return;
  if (!remote.archived && accountActive()) {
    const result = await sb.from("classes").update({ archived: true }).eq("id", cls.id).eq("teacher_id", session.user.id);
    if (result.error) throw result.error;
  }
  for (const bucket of ["materials", "work"]) {
    const paths = await classStoragePaths(bucket, cls.id);
    for (let offset = 0; offset < paths.length; offset += 100) await deleteRemoteFiles(bucket, paths.slice(offset, offset + 100));
  }
  const deleted = await sb.from("classes").delete().eq("id", cls.id).eq("teacher_id", session.user.id).select("id").maybeSingle();
  if (deleted.error) throw deleted.error;
  if (!deleted.data) throw new Error("The online class could not be deleted. Try again while you are signed in.");
}
