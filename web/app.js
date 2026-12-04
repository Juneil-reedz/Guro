// The E-Pandu student website: a portal of class cards. Each class opens a room with the student's own
// grades, work to hand in, and chat with the teacher. Also announcements from all classes and a profile.
import "@fontsource/lexend/400.css";
import "@fontsource/lexend/600.css";
import "@fontsource/lexend/700.css";
import "./web.css";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_KEY, MAX_FILE_MB, VAPID_PUBLIC } from "../src/shared/config.js";
import { createKeyring } from "../src/shared/keyring.js";
import { isEncrypted } from "../src/shared/e2ee.js";

// What a link from an email brought with it (read before Supabase takes it out of the address).
const LANDING = { hash: new URLSearchParams(location.hash.slice(1)), q: new URLSearchParams(location.search) };
const HERE = location.origin + location.pathname;
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "guro-student-auth" } });
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (iso, o = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) => (iso ? new Date(iso).toLocaleString("en-PH", o) : "");
const MARK = `<svg viewBox="0 0 32 32" fill="none" stroke="#1e3d36" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8c4-2 8-2 12 1 4-3 8-3 12-1v17c-4-2-8-2-12 1-4-3-8-3-12-1z"/><path d="M16 9v17"/></svg>`;
const IC = {
  classes: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  news: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  grades: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  work: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 13h6M9 17h4"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  file: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>',
  materials: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6h14v-6"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  dots: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  reply: '<path d="M10 7 4 12l6 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/>',
  forward: '<path d="M14 7l6 5-6 5"/><path d="M20 12H10a6 6 0 0 0-6 6v1"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  group: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19a6 6 0 0 1 12 0"/><path d="M16 5.5a3 3 0 0 1 0 5.8M18 19a5.5 5.5 0 0 0-3-4.9"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  leave: '<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;

// Messages sit above the tab bar so they never cover the page you're reading. The same message again
// updates the one on screen; at most two show at once, and a tap closes one.
const TOAST_MS = { ok: 3000, info: 4000, err: 6000 };
function notify(kind, title, msg = "", ms) {
  const box = $("toasts"), key = `${kind}|${title}|${msg}`;
  ms ??= TOAST_MS[kind] || 4000;
  const same = [...box.children].find((x) => x.dataset.key === key);
  if (same) { same.restart(ms); return; }
  // Once something works, earlier problems no longer apply.
  if (kind === "ok") box.querySelectorAll(".nt.err").forEach((x) => x.remove());
  const n = document.createElement("div");
  n.className = "nt " + kind;
  n.dataset.key = key;
  n.setAttribute("role", kind === "err" ? "alert" : "status");
  n.innerHTML = `<div class="ni">${kind === "ok" ? "✓" : kind === "err" ? "!" : "i"}</div><div><b>${esc(title)}</b>${msg ? `<p>${esc(msg)}</p>` : ""}</div>`;
  let timer;
  n.restart = (wait) => { clearTimeout(timer); timer = setTimeout(() => n.remove(), wait); };
  n.onclick = () => n.remove();
  box.appendChild(n);
  while (box.children.length > 2) box.firstChild.remove();
  n.restart(ms);
}
const errText = (e) => (e?.message === "Failed to fetch" ? "No internet connection. Try again when you're online." : e?.message || String(e));
async function busy(btn, label, fn) {
  if (btn?.classList.contains("busy")) return;
  const html = btn?.innerHTML;
  if (btn) { btn.classList.add("busy"); btn.innerHTML = `<span class="spin"></span>${esc(label)}`; }
  try { return await fn(); } catch (e) { notify("err", "That didn't work", errText(e), 6000); } finally { if (btn && document.body.contains(btn)) { btn.classList.remove("busy"); btn.innerHTML = html; } }
}

/* ---------- state ---------- */
// Screens: #classes, #news, #profile, and #class/<id>/<grades|work|chat> for one class's room.
const St = { user: null, tab: "classes", room: null, rtab: "grades", chat: "teacher", feed: "all", dl: "up", q: "", wq: "", wf: "all", photos: {}, reply: null, edit: null, roster: [], pending: [], paused: [], groups: [], gmsgs: [], invite: null, classes: [], posts: [], asg: [], subs: [], grades: [], msgs: [], profile: null, channel: null };
const myRoster = (cid) => St.roster.find((r) => r.class_id === cid);
const clsOf = (id) => St.classes.find((c) => c.id === id);
const seenKey = (cid) => `guro-seen-${St.user.id}-${cid}`;
const unreadOf = (cid) => {
  const seen = +(localStorage.getItem(seenKey(cid)) || 0), r = myRoster(cid);
  return St.msgs.filter((m) => m.class_id === cid && m.sender !== St.user.id && (!m.roster_id || m.roster_id === r?.id) && new Date(m.created_at).getTime() > seen).length;
};
const dueList = () => St.asg.filter((a) => !a.deleted && !St.subs.some((s) => s.assignment_id === a.id) && (!a.due_at || new Date(a.due_at) > new Date(Date.now() - 3 * 86400000))).sort((a, b) => (a.due_at || "9").localeCompare(b.due_at || "9"));
const PERIOD_ORDER = ["Prelim", "Midterm", "Semi-final", "Finals"];
const periodIdx = (t) => { const i = PERIOD_ORDER.indexOf(t); return i < 0 ? 9 : i; };
const latestGrade = (cid) => { const r = myRoster(cid), gs = St.grades.filter((g) => g.roster_id === r?.id).sort((a, b) => periodIdx(b.term) - periodIdx(a.term)); return gs.find((g) => g.data?.final) || gs[0]; };
const myName = () => St.profile?.display_name || St.roster[0]?.name || (St.user?.email || "").split("@")[0];
const initials = (n) => (n || "?").replace(/^(prof\.?|professor|dr\.?|engr\.?|ma'?am|sir|mr\.?|ms\.?|mrs\.?|ustadh|ustadha)\s+/i, "").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
const avatar = (src, name, size = "") => `<span class="avatar ${size}">${src ? `<img src="${esc(src)}" alt="">` : esc(initials(name))}</span>`;

// One copy of each message, oldest first.
const tidyMsgs = (list) => [...new Map(list.map((x) => [x.id, x])).values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
// Each class loads its newest messages; older ones load when the student asks for them.
const MSG_PAGE = 150;
async function loadOlder(cid) {
  const oldest = St.msgs.filter((m) => m.class_id === cid).sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  const { data, error } = await sb.from("messages").select("*").eq("class_id", cid).lt("created_at", oldest?.created_at || new Date().toISOString()).order("created_at", { ascending: false }).limit(MSG_PAGE);
  if (error) throw error;
  St.moreMsgs[cid] = (data || []).length === MSG_PAGE;
  await openAll(data || []);
  St.msgs = tidyMsgs([...(data || []), ...St.msgs]);
}
// ---------- end-to-end encryption ----------
// Every chat is encrypted on the sender's device. Chats are "p:<roster id>" (with the teacher), "c:<class id>"
// (the class chat) and "g:<group id>" (a group chat). St.e2ee is "ready", "setup", "recover" or "error".
const convOf = (m) => (m.group_id ? "g:" + m.group_id : m.roster_id ? "p:" + m.roster_id : "c:" + m.class_id);
async function openMsg(m) {
  const conv = convOf(m);
  if (isEncrypted(m.body)) { m.cipher = m.body; const t = St.keys ? await St.keys.decrypt(m.body, conv) : null; m.locked = t === null; m.body = t ?? ""; }
  if (isEncrypted(m.reply_body)) m.reply_body = (St.keys ? await St.keys.decrypt(m.reply_body, conv) : null) ?? "Encrypted message";
  return m;
}
const openAll = (list) => Promise.all(list.map(openMsg));
const seal = (text, conv) => St.keys.encrypt(text, conv);

async function loadAll() {
  St.loadedAt = Date.now();
  const uid = St.user.id;
  if (St.keys?.user !== uid) { St.keys = createKeyring({ sb, userId: uid }); St.keys.user = uid; }
  St.e2ee = await St.keys.status().catch(() => "error");
  const [ro, pend, prof, paused] = await Promise.all([
    sb.from("roster").select("*").eq("student_user", uid).eq("removed", false),
    sb.rpc("my_pending"),
    sb.from("profiles").select("*").eq("id", uid).maybeSingle(),
    sb.rpc("my_paused_classes"),
  ]);
  if (St.user?.id !== uid) return;
  if (ro.error) throw ro.error;
  // Classes the teacher hasn't approved yet show as "waiting" with no content.
  St.pending = pend.data || [];
  // Classes whose teacher's E-Pandu access is paused stay listed, without content, so they don't just vanish.
  St.paused = paused.data || [];
  St.profile = prof.data || null;
  St.roster = (ro.data || []).filter((r) => r.approved);
  const ids = St.roster.map((r) => r.class_id);
  if (!ids.length) {
    Object.assign(St, { classes: [], posts: [], asg: [], subs: [], grades: [], msgs: [] });
    saveOfflineAssignments(uid);
    return;
  }
  const [c, p, a, s, g, m] = await Promise.all([
    sb.from("classes").select("*").in("id", ids).eq("archived", false),
    sb.from("posts").select("*").in("class_id", ids).order("created_at", { ascending: false }).limit(100),
    sb.from("assignments").select("*").in("class_id", ids).order("due_at", { ascending: true, nullsFirst: false }),
    sb.from("submissions").select("*").in("roster_id", St.roster.map((r) => r.id)),
    sb.from("grades").select("*").in("roster_id", St.roster.map((r) => r.id)),
    Promise.all(ids.map((id) => sb.from("messages").select("*").eq("class_id", id).order("created_at", { ascending: false }).limit(MSG_PAGE))).then((rs) => { const bad = rs.find((r) => r.error); return bad || { data: rs.flatMap((r) => r.data || []).reverse(), more: Object.fromEntries(ids.map((id, i) => [id, (rs[i].data || []).length === MSG_PAGE])) }; }),
  ]);
  if (St.user?.id !== uid) return;
  for (const r of [c, p, a, s, g, m]) if (r.error) throw r.error;
  St.moreMsgs = m.more || {};
  m.data = tidyMsgs(m.data);
  await openAll(m.data);
  St.photos = {};
  Object.assign(St, { classes: c.data, posts: p.data.filter((x) => !x.deleted), asg: a.data, subs: s.data, grades: g.data, msgs: m.data });
  saveOfflineAssignments(uid);
  await loadGroups(ids);
  if (St.user?.id !== uid) return;
  listen(ids);
  // Shares chat keys with classmates who turned on encrypted chat since; runs in the background.
  if (St.e2ee === "ready") void St.keys.shareAll().catch(() => {});
}

// Group chats students start themselves. If the database doesn't have them yet, the rest of the app still loads.
async function loadGroups(ids) {
  const { data: gs, error } = await sb.from("student_groups").select("*").in("class_id", ids).order("created_at");
  St.groups = error ? [] : gs || [];
  if (!St.groups.length) { St.gmsgs = []; return; }
  const { data: ms } = await sb.from("student_group_messages").select("*").in("group_id", St.groups.map((g) => g.id))
    .order("created_at", { ascending: false }).limit(400);
  St.gmsgs = tidyMsgs(ms || []);
  await openAll(St.gmsgs);
}

function listen(ids) {
  if (St.channel) sb.removeChannel(St.channel);
  St.channel = sb.channel("guro-msgs");
  for (const id of ids) St.channel.on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `class_id=eq.${id}` }, async ({ new: m }) => {
    if (!St.msgs.some((x) => x.id === m.id)) return;
    await openMsg(m);
    St.msgs = St.msgs.map((x) => (x.id === m.id ? { ...x, ...m } : x));
    if (St.room === m.class_id && St.rtab === "chat") render();
  });
  for (const g of St.groups) St.channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "student_group_messages", filter: `group_id=eq.${g.id}` }, async ({ new: m }) => {
    if (St.gmsgs.some((x) => x.id === m.id)) return;
    await openMsg(m);
    if (St.gmsgs.some((x) => x.id === m.id)) return;
    St.gmsgs.push(m);
    if (m.sender !== St.user.id && St.room && St.rtab === "chat" && St.chat === "group:" + m.group_id) render();
  });
  for (const id of ids) St.channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `class_id=eq.${id}` }, async ({ new: m }) => {
    if (St.msgs.some((x) => x.id === m.id)) return;
    await openMsg(m);
    if (St.msgs.some((x) => x.id === m.id)) return;
    St.msgs.push(m);
    if (m.sender === St.user.id) return;
    const here = St.room === m.class_id && St.rtab === "chat";
    render();
    if (!here && m.from_teacher) notify("info", `New message from ${clsOf(m.class_id)?.teacher_name || "your teacher"}`, m.locked ? "" : m.body.slice(0, 80));
  });
  St.channel.subscribe();
}

/* ---------- live class ---------- */
const isLive = (c) => !!c?.live_url && c.live_since && Date.now() - new Date(c.live_since).getTime() < 6 * 3600e3;
// Join in the browser. Without disableDeepLinking, Jitsi's page on a phone tries to open the Jitsi app, and
// iPhone Safari answers "the address is invalid" when the app isn't installed.
const isJitsi = (c) => c.live_url.includes("meet.jit.si");
const joinUrl = (c) => (isJitsi(c) ? `${c.live_url}#userInfo.displayName=${encodeURIComponent(JSON.stringify(myName()))}&config.disableDeepLinking=true&config.prejoinConfig.enabled=true` : c.live_url);
const appUrl = (c) => `${c.live_url}#userInfo.displayName=${encodeURIComponent(JSON.stringify(myName()))}`;
const liveBanner = (c, withCode) => (isLive(c) ? `<a class="livejoin" href="${esc(joinUrl(c))}" target="_blank" rel="noopener" style="--c:${esc(c.color || "#24574b")}"><span class="livedot"></span><span class="lj"><b>${withCode ? esc(c.code) + " is live: " : ""}${esc(c.live_title || "Class meeting")}</b><small>${esc(c.teacher_name || "Your teacher")} started it at ${fmt(c.live_since, { hour: "numeric", minute: "2-digit" })}. Tap to join.</small></span><span class="btn sm chalk">${svg("video")}Join</span></a>${isJitsi(c) && /Android|iPhone|iPad|iPod/.test(navigator.userAgent) ? `<p class="small mute appjoin">Have the Jitsi Meet app? <a href="${esc(appUrl(c))}" target="_blank" rel="noopener">Join with the app instead</a>. Joining in the browser works without it.</p>` : ""}` : "");

/* ---------- phone notifications ---------- */
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushOK = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const PUSH = { on: false };
async function pushState() {
  if (!pushOK) return (PUSH.on = false);
  const reg = await navigator.serviceWorker.getRegistration();
  PUSH.on = !!(reg && (await reg.pushManager.getSubscription()) && Notification.permission === "granted");
  return PUSH.on;
}
const b64u = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4), b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
async function enablePush() {
  if (isIOS && !standalone) return iosSteps();
  if (!pushOK) return notify("err", "This browser can't show notifications", "Use Chrome on Android, or add E-Pandu to the Home Screen on iPhone.", 7000);
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return notify("err", "Notifications are blocked", "Allow notifications for this site in your phone's or browser's settings, then try again.", 8000);
  const reg = await registerWorker();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUBLIC) }));
  const j = sub.toJSON();
  const { error } = await sb.rpc("save_push_sub", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
  PUSH.on = true; localStorage.removeItem("guro-push-later");
  render(); notify("ok", "Notifications are on", "You'll get messages, announcements, new work, grades and live classes on this device.", 6000);
}
async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration(), sub = reg && (await reg.pushManager.getSubscription());
  if (sub) { await sb.from("push_subs").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
  PUSH.on = false; render(); notify("ok", "Notifications are off", "On this device.");
}
function iosSteps() {
  openSheet(`<h2>Get notifications on iPhone</h2><p class="small mute">iPhones only allow notifications from apps on the Home Screen. It takes a few seconds:</p>
    <ol class="steps"><li>Tap the <b>Share</b> button ${svg("share")} at the bottom of Safari.</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>E-Pandu</b> from your Home Screen and sign in.</li><li>Tap <b>Turn on notifications</b> there.</li></ol>
    <button class="btn wide" data-act="closesheet">Got it</button>`);
}
const pushCard = () => (St.user && !PUSH.on && !localStorage.getItem("guro-push-later") && (pushOK || isIOS) ? `<div class="pushcard">${svg("bell")}<div><b>Get notified on your phone</b><small>New messages, announcements, work, grades and live classes, even when E-Pandu is closed.</small></div><div class="row nowrap"><button class="btn sm pri" data-act="pushon">Turn on</button><button class="btn sm" data-act="pushlater">Later</button></div></div>` : "");

/* ---------- screens ---------- */
function classes() {
  const due = dueList(), unread = St.classes.reduce((n, c) => n + unreadOf(c.id), 0);
  const first = myName().split(" ")[0];
  const nothing = !St.classes.length && !St.pending.length && !St.paused.length;
  const listed = St.classes.length + St.paused.length;
  return `<section class="welcome"><div><div class="hi">Hi, ${esc(first)}!</div><h1>${nothing ? "Let's join your first class" : `You have ${listed} class${listed === 1 ? "" : "es"}`}</h1>
    <p>${nothing ? "Ask your teacher for the class code, then enter it with your student number." : due.length ? `Next to hand in: <b>${esc(due[0].title)}</b>${due[0].due_at ? `, due ${fmt(due[0].due_at, { weekday: "short", month: "short", day: "numeric" })}` : ""}` : "You're all caught up. Nice work!"}</p></div>
    ${nothing ? "" : `<div class="stats"><a href="#classes" class="stat"><b>${due.length}</b><span>to hand in</span></a><a href="#news" class="stat"><b>${St.posts.length}</b><span>new posts</span></a><span class="stat ${unread ? "hot" : ""}"><b>${unread}</b><span>new messages</span></span></div>`}</section>
  ${St.classes.filter(isLive).map((c) => liveBanner(c, true)).join("")}
  ${pushCard()}
  ${(() => { const soon = dueSoon().sort((a, b) => a.due - b.due); return soon.length ? `<a class="duesoon" href="#news">${svg("clock")}<span><b>Due soon:</b> ${soon.slice(0, 2).map((x) => `${esc(x.a.title)} (${esc(x.c.code)}, ${relDue(x.due)})`).join(" · ")}${soon.length > 2 ? ` and ${soon.length - 2} more` : ""}</span></a>` : ""; })()}
  ${nothing ? joinCard() : `<div class="sechead"><h2>My classes</h2><button class="btn sm" data-act="refresh">${svg("refresh")}Refresh</button></div>
  ${St.classes.length + St.pending.length + St.paused.length > 1 ? searchBox("csearch", St.q, "Search classes or teachers") : ""}
  <div class="cgrid">${St.classes.map(classCard).join("")}${St.paused.map(pausedCard).join("")}${St.pending.map(pendingCard).join("")}<button class="ccard add" data-act="joinform"><span class="plus">+</span><b>Join a class</b><span class="small mute">Use the code from your teacher</span></button></div><p class="card empty nomatch" id="cnone" hidden>No class matches your search.</p>`}`;
}
function classCard(c) {
  const g = latestGrade(c.id), d = g?.data, fail = d && d.pct !== null && d.pct < d.pass;
  const todo = dueList().filter((a) => a.class_id === c.id).length, un = unreadOf(c.id);
  return `<a class="ccard" href="#class/${c.id}/grades" data-s="${esc([c.code, c.title, c.section, c.teacher_name].join(" ").toLowerCase())}" style="--c:${esc(c.color || "#24574b")}">
    <div class="cban"><div><span class="ccode">${esc(c.code)}</span><span class="csec">${esc(c.section)}</span></div>${isLive(c) ? '<em class="livepill"><span class="livedot"></span>LIVE</em>' : un ? `<em class="badge">${un}</em>` : ""}</div>
    <div class="cbody"><h3>${esc(c.title)}</h3><div class="teacher">${avatar(c.teacher_avatar, c.teacher_name, "xs")}<span>${esc(c.teacher_name || "Your teacher")}</span></div>
    ${c.schedule || c.room ? `<div class="meta">${svg("clock")}<span>${[c.schedule, c.room].filter(Boolean).map(esc).join(" · ")}</span></div>` : ""}</div>
    <div class="cfoot"><span class="pill ${d ? (fail ? "bad" : "ok") : ""}">${d ? `${svg("grades")}${esc(d.final?.grade || d.grade)} · ${esc(d.final ? "Final" : g.term)}` : "No grade yet"}</span>${todo ? `<span class="pill warn">${svg("work")}${todo} to do</span>` : ""}${un ? `<span class="pill blue">${svg("chat")}${un} new</span>` : ""}</div></a>`;
}
function pendingCard(p) {
  return `<div class="ccard wait" data-s="${esc([p.code, p.title, p.section, p.teacher_name].join(" ").toLowerCase())}"><div class="cban"><div><span class="ccode">${esc(p.code)}</span><span class="csec">${esc(p.section)}</span></div><span class="pill warn">Waiting</span></div>
    <div class="cbody"><h3>${esc(p.title)}</h3><p class="small mute">${esc(p.teacher_name || "Your teacher")} needs to approve you first. Student no. ${esc(p.student_no)}.</p></div>
    <div class="cfoot"><button class="btn sm" data-act="refresh">Check again</button></div></div>`;
}
function pausedCard(p) {
  return `<div class="ccard wait paused" data-s="${esc([p.code, p.title, p.section, p.teacher_name].join(" ").toLowerCase())}"><div class="cban"><div><span class="ccode">${esc(p.code)}</span><span class="csec">${esc(p.section)}</span></div><span class="pill">Paused</span></div>
    <div class="cbody"><h3>${esc(p.title)}</h3><p class="small mute">${esc(p.teacher_name || "Your teacher")} has paused this class on E-Pandu for now. Your grades and work are kept and come back when it reopens.</p></div>
    <div class="cfoot"><button class="btn sm" data-act="refresh">Check again</button></div></div>`;
}
function joinCard() {
  return `<div class="card joincard"><h2>Join a class</h2><p class="small mute">Use your student number exactly as the school gave it.</p>${joinFields()}</div>`;
}
const joinFields = () => `<div class="form"><label>Class code<input id="j_code" placeholder="e.g. 7KQ-24M" autocapitalize="characters" autocomplete="off"></label><label>Your student number<input id="j_no" placeholder="e.g. 2026-00123" autocomplete="off"></label><button class="btn pri wide" data-act="join">Join class</button></div>`;

/* ---------- deadlines ---------- */
// Every assignment with a due date, with where the student stands on it.
function deadlines() {
  const now = Date.now();
  return St.asg.filter((a) => !a.deleted && a.due_at && clsOf(a.class_id)).map((a) => {
    const r = myRoster(a.class_id), s = St.subs.find((x) => x.assignment_id === a.id && x.roster_id === r?.id), due = new Date(a.due_at).getTime();
    const st = s ? (s.score !== null && s.score !== undefined ? "graded" : s.submitted_at && new Date(s.submitted_at).getTime() > due ? "late" : "done") : due < now ? "missed" : "open";
    return { a, s, due, st, c: clsOf(a.class_id) };
  });
}
const DAY = 86400000;
function relDue(due) {
  const d = due - Date.now(), abs = Math.abs(d), h = Math.round(abs / 3600000), dd = Math.round(abs / DAY);
  const t = abs < 3600000 ? `${Math.max(1, Math.round(abs / 60000))} min` : abs < DAY ? `${h} hour${h === 1 ? "" : "s"}` : `${dd} day${dd === 1 ? "" : "s"}`;
  return d >= 0 ? `in ${t}` : `${t} ago`;
}
const dueSoon = () => deadlines().filter((x) => x.st === "open" && x.due - Date.now() < 2 * DAY);
function dlRow(x, hist) {
  const pill = { open: x.due - Date.now() < DAY ? ["warn", "Due " + relDue(x.due)] : ["", "Due " + relDue(x.due)], missed: ["bad", hist ? "Missed" : "Overdue"], done: ["ok", "Handed in"], late: ["warn", "Handed in late"], graded: ["ok", `${x.s?.score}/${x.a.max_score}`] }[x.st];
  return `<a class="dlrow" href="#class/${x.c.id}/work" style="--c:${esc(x.c.color || "#24574b")}"><span class="dldate"><b>${new Date(x.due).getDate()}</b><small>${fmt(x.a.due_at, { month: "short" })}</small></span><span class="fn"><b>${esc(x.a.title)}</b><small>${esc(x.c.code)} · ${fmt(x.a.due_at, { weekday: "short", hour: "numeric", minute: "2-digit" })}</small></span><span class="pill ${pill[0]}">${pill[1]}</span></a>`;
}
function deadlinesCard() {
  const all = deadlines(), now = Date.now();
  const up = all.filter((x) => (x.st === "open" || (x.st === "missed" && now - x.due < 7 * DAY))).sort((a, b) => a.due - b.due);
  const hist = all.filter((x) => x.st !== "open" && !(x.st === "missed" && now - x.due < 7 * DAY)).sort((a, b) => b.due - a.due);
  const groups = [["Overdue", (x) => x.st === "missed"], ["Today", (x) => x.st === "open" && new Date(x.due).toDateString() === new Date().toDateString()], ["Tomorrow", (x) => x.st === "open" && new Date(x.due).toDateString() === new Date(now + DAY).toDateString()], ["This week", (x) => x.st === "open" && x.due - now < 7 * DAY], ["Later", () => true]];
  const used = new Set();
  const grouped = groups.map(([label, f]) => { const items = up.filter((x) => !used.has(x) && f(x)); items.forEach((x) => used.add(x)); return items.length ? `<div class="dlgroup ${label === "Overdue" ? "bad" : ""}">${label}</div>${items.map((x) => dlRow(x)).join("")}` : ""; }).join("");
  const done = hist.filter((x) => x.st !== "missed").length;
  return `<section class="card dlcard"><div class="row between nowrap"><h2>${svg("clock")}Deadlines</h2><div class="seg mini2"><button data-dl="up" class="${St.dl === "up" ? "on" : ""}">Upcoming${up.length ? ` <span class="n">${up.length}</span>` : ""}</button><button data-dl="hist" class="${St.dl === "hist" ? "on" : ""}">History</button></div></div>
    ${St.dl === "up" ? (grouped || `<p class="small mute dlempty">Nothing due. Deadlines from all your classes show up here by themselves.</p>`)
      : hist.length ? `<p class="small mute" style="margin-top:6px">${done} of ${hist.length} handed in.</p>${hist.map((x) => dlRow(x, true)).join("")}` : `<p class="small mute dlempty">Past deadlines show here, with what you handed in.</p>`}</section>`;
}

function news() {
  const list = St.posts.filter((p) => St.feed === "all" || p.class_id === St.feed);
  return `<div class="sechead"><h2>Announcements</h2></div>${St.classes.length ? deadlinesCard() : ""}<h3 class="subhead">Posts from your teachers</h3>
  ${St.classes.length > 1 ? `<div class="chips"><button data-feed="all" class="${St.feed === "all" ? "on" : ""}">All classes</button>${St.classes.map((c) => `<button data-feed="${c.id}" class="${St.feed === c.id ? "on" : ""}" style="--c:${esc(c.color)}">${esc(c.code)}</button>`).join("")}</div>` : ""}
  ${list.map((p) => { const c = clsOf(p.class_id) || {}; return `<article class="card post" style="--c:${esc(c.color || "#24574b")}">
    <div class="phead">${avatar(c.teacher_avatar, c.teacher_name, "sm")}<div><b>${esc(c.teacher_name || "Your teacher")}</b><div class="small mute"><a class="ctag" href="#class/${c.id}/materials">${esc(c.code)}</a> · ${fmt(p.created_at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div></div></div>
    <h3>${esc(p.title)}</h3>${p.body ? `<p class="pbody">${esc(p.body)}</p>` : ""}
    ${(p.files || []).length ? `<div class="files">${p.files.map((f) => `<button class="att" data-mat="${esc(f.path)}" data-name="${esc(f.name)}">${svg("file")}<span>${esc(f.name)}</span></button>`).join("")}</div>` : ""}</article>`; }).join("") || `<div class="card empty">${St.classes.length ? "No announcements yet. Your teachers' posts show up here." : "Join a class to see announcements from your teacher."}</div>`}`;
}

function profile() {
  const p = St.profile || {}, name = myName(), dark = document.documentElement.classList.contains("dark");
  return `<section class="card pcard"><div class="pav">${avatar(p.avatar, name, "xl")}<label class="camera" aria-label="Change photo">${svg("camera")}<input type="file" accept="image/*" data-photo="1"></label></div>
    <h2>${esc(name)}</h2><div class="small mute">${esc(St.user.email)}</div>
    <div class="row center"><label class="btn sm">${svg("camera")}${p.avatar ? "Change photo" : "Add a photo"}<input type="file" accept="image/*" data-photo="1" hidden></label>${p.avatar ? '<button class="btn sm" data-act="rmphoto">Remove</button>' : ""}</div>
    <p class="small mute">Your teachers and classmates see your photo, so they know it's really you.</p></section>
  ${progressCard()}
  <section class="card"><h3>Your name</h3><p class="small mute">How your name shows on E-Pandu.</p><div class="row nowrap"><input id="pname" value="${esc(p.display_name || "")}" placeholder="${esc(St.roster[0]?.name || "Your full name")}" maxlength="120"><button class="btn pri" data-act="savename">Save</button></div></section>
  <section class="card"><h3>Your classes</h3>${St.classes.length || St.pending.length || St.paused.length ? `<div class="mini">${St.classes.map((c) => `<a href="#class/${c.id}/grades" style="--c:${esc(c.color)}"><b>${esc(c.code)}</b><span>${esc(c.title)}</span><small>No. ${esc(myRoster(c.id)?.student_no || "")}</small></a>`).join("")}${St.paused.map((x) => `<div style="--c:#8d8a7d"><b>${esc(x.code)}</b><span>${esc(x.title)}</span><small>Paused by your teacher</small></div>`).join("")}${St.pending.map((x) => `<div style="--c:var(--chalk)"><b>${esc(x.code)}</b><span>${esc(x.title)}</span><small>Waiting for approval</small></div>`).join("")}</div>` : '<p class="small mute">You haven\'t joined a class yet.</p>'}
    <button class="btn sm" data-act="joinform" style="margin-top:12px">+ Join a class</button></section>
  <section class="card"><h3>Settings</h3>
    <div class="setrow"><span>Dark mode</span><button class="switch ${dark ? "on" : ""}" data-act="theme" role="switch" aria-checked="${dark}" aria-label="Dark mode"><i></i></button></div>
    <div class="setrow"><span>Phone notifications${PUSH.on ? "" : isIOS && !standalone ? '<small class="block mute">Add E-Pandu to your Home Screen first</small>' : ""}</span><button class="switch ${PUSH.on ? "on" : ""}" data-act="${PUSH.on ? "pushoff" : "pushon"}" role="switch" aria-checked="${PUSH.on}" aria-label="Phone notifications"><i></i></button></div>
    <div class="setrow"><span>Encrypted chat</span>${St.e2ee === "ready" ? '<span class="tag ok">On</span>' : `<button class="btn sm" data-act="e2ee">${St.e2ee === "recover" ? "Unlock" : "Turn on"}</button>`}</div>
    <div class="setrow"><span>Password</span><button class="btn sm" data-act="pwform">Change</button></div>
    <div class="setrow"><span>E-Pandu shows only your own grades and work.</span></div></section>
  <button class="btn wide out" data-act="signout">Sign out</button>`;
}

/* ---------- my progress (profile) ---------- */
function progressCard() {
  if (!St.classes.length) return "";
  const rows = St.classes.map((c) => {
    const r = myRoster(c.id), gs = St.grades.filter((g) => g.roster_id === r?.id).sort((a, b) => periodIdx(a.term) - periodIdx(b.term));
    const last = gs[gs.length - 1]?.data, fin = gs.find((g) => g.data?.final?.pct != null)?.data.final;
    const pct = fin?.pct ?? last?.pct ?? null, grade = fin?.grade ?? last?.grade ?? null, pass = last?.pass ?? 75;
    const att = last?.attendance, attPct = att?.total ? ((att.P + att.L + att.E) / att.total) * 100 : null;
    const ds = deadlines().filter((x) => x.c.id === c.id && x.st !== "open"), handed = ds.filter((x) => x.st !== "missed").length, onTime = ds.filter((x) => x.st === "done" || x.st === "graded").length;
    return { c, gs, pct, grade, pass, attPct, due: ds.length, handed, onTime };
  });
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const gAvg = avg(rows.filter((x) => x.pct !== null).map((x) => x.pct)), aAvg = avg(rows.filter((x) => x.attPct !== null).map((x) => x.attPct));
  const due = rows.reduce((n, x) => n + x.due, 0), handed = rows.reduce((n, x) => n + x.handed, 0), onTime = rows.reduce((n, x) => n + x.onTime, 0);
  const tile = (v, l, sub) => `<div class="ptile"><b>${v}</b><span>${l}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const pctTxt = (v) => (v === null ? "—" : Math.round(v) + "%");
  return `<section class="card prog"><h3>${svg("grades")}My progress</h3><p class="small mute">From the grades your teachers published and the work you handed in.</p>
    <div class="ptiles">${tile(pctTxt(gAvg), "Average grade", rows.filter((x) => x.pct !== null).length + " of " + rows.length + " classes graded")}${tile(due ? `${handed}/${due}` : "—", "Work handed in", due ? `${Math.round((onTime / due) * 100)}% on time` : "No deadlines yet")}${tile(pctTxt(aAvg), "Attendance", "Present, late or excused")}</div>
    <div class="pbars" role="table" aria-label="Grade in each class">${rows.map((x) => `<a class="pbar" role="row" href="#class/${x.c.id}/grades" title="${esc(x.c.code)}: ${x.pct === null ? "no grade yet" : x.pct.toFixed(1) + "% (" + x.grade + ")"}${x.attPct !== null ? ", attendance " + Math.round(x.attPct) + "%" : ""}">
      <span class="pl" role="cell"><b>${esc(x.c.code)}</b><small>${esc(x.gs.map((g) => `${g.term} ${g.data.pct === null ? "—" : Math.round(g.data.pct) + "%"}`).join(" → ") || "No grade published yet")}</small></span>
      <span class="track" role="cell"><i style="width:${x.pct === null ? 0 : Math.max(2, Math.min(100, x.pct))}%"></i><em style="left:${x.pass}%" title="Passing ${x.pass}%"></em></span>
      <span class="pv ${x.pct !== null && x.pct < x.pass ? "bad" : ""}" role="cell">${x.pct === null ? "—" : `${esc(x.grade)}<small>${Math.round(x.pct)}%${x.pct < x.pass ? " · below passing" : ""}</small>`}</span></a>`).join("")}</div>
    <p class="small mute">The line on each bar is the passing mark. Tap a class to see the breakdown.</p></section>`;
}

/* ---------- a class's room ---------- */
function room() {
  const c = clsOf(St.room);
  if (!c) return `<a class="back" href="#classes">${svg("back")}All classes</a><div class="card empty">This class isn't available. Your teacher may not have approved you yet.</div>`;
  const un = unreadOf(c.id), todo = dueList().filter((a) => a.class_id === c.id).length;
  const tabs = [["grades", "Grades", 0], ["work", "Work", todo], ["materials", "Materials", 0], ["chat", "Chat", St.rtab === "chat" ? 0 : un]];
  return `<a class="back" href="#classes">${svg("back")}All classes</a>
  <section class="rhead" style="--c:${esc(c.color || "#24574b")}"><div class="ccode">${esc(c.code)} · ${esc(c.section)}</div><h1>${esc(c.title)}</h1>
    <div class="rmeta"><span class="teacher">${avatar(c.teacher_avatar, c.teacher_name, "xs")}${esc(c.teacher_name || "Your teacher")}</span>${c.schedule || c.room ? `<span class="meta">${svg("clock")}${[c.schedule, c.room].filter(Boolean).map(esc).join(" · ")}</span>` : ""}</div></section>
  ${liveBanner(c)}
  <nav class="rtabs">${tabs.map(([k, l, n]) => `<a href="#class/${c.id}/${k}" class="${St.rtab === k ? "on" : ""}">${svg(k)}${l}${n ? `<em>${n}</em>` : ""}</a>`).join("")}</nav>
  <div class="rbody">${{ grades: roomGrades, work: roomWork, materials: roomMaterials, chat: roomChat }[St.rtab](c)}</div>`;
}
function roomGrades(c) {
  const r = myRoster(c.id);
  const gs = St.grades.filter((g) => g.roster_id === r.id).sort((a, b) => periodIdx(a.term) - periodIdx(b.term));
  const att = gs[gs.length - 1]?.data?.attendance;
  if (!gs.length) return `<div class="card empty">${svg("grades")}<p>${esc(c.teacher_name || "Your teacher")} hasn't published grades for ${esc(c.code)} yet. They show here once published.</p></div>`;
  return gs.map((g) => { const d = g.data, fail = d.pct !== null && d.pct < d.pass; return `<div class="card gradecard"><div class="small mute">${esc(g.term)} grade</div><div class="big ${fail ? "bad" : ""}">${esc(d.grade)}</div><div class="small mute">${d.pct === null ? "" : d.pct.toFixed(1) + "% · "}published ${fmt(g.published_at, { month: "short", day: "numeric" })}</div>${d.final ? `<div class="final"><div class="small mute">Final grade</div><div class="big">${esc(d.final.grade)}</div></div>` : ""}</div>
    ${d.comps.map((cp) => `<div class="card"><div class="row between"><b>${esc(cp.name)}</b><span class="small mute">${cp.w}% of the grade</span></div><div class="row nowrap" style="margin-top:8px"><div class="meter"><i style="width:${cp.pct ?? 0}%"></i></div><b>${cp.pct === null ? "—" : cp.pct.toFixed(0) + "%"}</b></div><div class="small mute" style="margin-top:8px">${cp.items.map((it) => `${esc(it.name)}: ${it.score ?? "—"}/${it.max}`).join(" · ") || "No scores yet"}</div></div>`).join("")}`; }).join("")
    + (att ? `<div class="card"><div class="row between"><b>Attendance</b><span>${att.P + att.L + att.E} of ${att.total} meetings</span></div><div class="small mute" style="margin-top:4px">${att.A} absent · ${att.L} late · ${att.E} excused</div></div>` : "");
}
function roomWork(c) {
  const r = myRoster(c.id), all = St.asg.filter((a) => !a.deleted && a.class_id === c.id);
  const stOf = (a) => { const s = St.subs.find((x) => x.assignment_id === a.id && x.roster_id === r?.id); return s ? (s.score !== null ? "graded" : "in") : "todo"; };
  const count = (k) => all.filter((a) => k === "all" || stOf(a) === k).length;
  const list = all.filter((a) => St.wf === "all" || stOf(a) === St.wf);
  const head = all.length ? `${searchBox("wsearch", St.wq, "Search work in " + c.code)}<div class="chips">${[["all", "All"], ["todo", "To do"], ["in", "Handed in"], ["graded", "Graded"]].map(([k, l]) => `<button data-wf="${k}" class="${St.wf === k ? "on" : ""}">${l} <span class="n">${count(k)}</span></button>`).join("")}</div>` : "";
  return head + list.map((a) => { const s = St.subs.find((x) => x.assignment_id === a.id && x.roster_id === r?.id); const late = a.due_at && new Date() > new Date(a.due_at); return `<div class="card wcard" data-s="${esc([a.title, a.instructions, a.term, ...(a.files || []).map((f) => f.name)].join(" ").toLowerCase())}"><div class="row between nowrap"><b>${esc(a.title)}</b>${s ? (s.score !== null ? `<span class="tag ok">${s.score}/${a.max_score}</span>` : '<span class="tag ok">Handed in</span>') : late ? '<span class="tag bad">Past due</span>' : '<span class="tag warn">To do</span>'}</div><div class="small mute" style="margin-top:4px">${a.term ? `<span class="pill">${esc(a.term)}</span> ` : ""}${a.due_at ? "Due " + fmt(a.due_at) + " · " : ""}${a.max_score} points</div>${a.instructions ? `<p class="small" style="margin-top:8px;white-space:pre-wrap">${esc(a.instructions)}</p>` : ""}${(a.files || []).length ? `<div class="asgfiles"><div class="small mute">From your teacher</div><div class="files">${a.files.map((f) => `<button class="att" data-mat="${esc(f.path)}" data-name="${esc(f.name)}">${svg("file")}<span>${esc(f.name)}</span></button>`).join("")}</div></div>` : ""}
    ${s ? `<div class="files">${(s.files || []).map((f) => `<button class="att" data-work="${esc(f.path)}" data-name="${esc(f.name)}">${svg("file")}<span>${esc(f.name)}</span></button>`).join("")}</div>${s.feedback ? `<p class="small fb"><b>${esc(c.teacher_name || "Teacher")}:</b> ${esc(s.feedback)}</p>` : ""}${s.score === null ? `<label class="drop" style="margin-top:10px"><input type="file" data-up="${a.id}" multiple>Replace your work<span class="small">Up to ${MAX_FILE_MB} MB per file</span></label>` : ""}`
    : `<label class="drop" style="margin-top:12px"><input type="file" data-up="${a.id}" multiple><b>Tap to hand in your work</b><span class="small">PDF, Word, photos · up to ${MAX_FILE_MB} MB per file</span></label>`}</div>`; }).join("") || (all.length ? `<div class="card empty">${svg("work")}<p>Nothing here.</p></div>` : `<div class="card empty">${svg("work")}<p>No assignments in ${esc(c.code)} yet.</p></div>`) + '<p class="card empty nomatch" id="wnone" hidden>No work matches your search.</p>';
}
const searchBox = (id, v, ph) => `<label class="search">${svg("search")}<input id="${id}" type="search" value="${esc(v)}" placeholder="${esc(ph)}" autocomplete="off" enterkeyhint="search"></label>`;
// Filter cards as you type, without redrawing the page (so the keyboard stays open).
function applySearch() {
  for (const [id, sel, none] of [["csearch", ".cgrid .ccard[data-s]", "cnone"], ["wsearch", ".wcard", "wnone"], ["msearch", ".mfile", "mnone"]]) {
    const box = $(id); if (!box) continue;
    const q = box.value.trim().toLowerCase(), cards = [...document.querySelectorAll(sel)];
    let shown = 0;
    for (const el of cards) { const ok = !q || q.split(/\s+/).every((w) => el.dataset.s.includes(w)); el.hidden = !ok; if (ok) shown++; }
    if ($(none)) $(none).hidden = !q || shown > 0;
    const add = document.querySelector(".ccard.add"); if (add && id === "csearch") add.hidden = !!q;
  }
}
// Everything the teacher posted in this class: files to download first, then the announcements.
function roomMaterials(c) {
  const posts = St.posts.filter((p) => p.class_id === c.id);
  const files = [...posts.flatMap((p) => (p.files || []).map((f) => ({ ...f, when: p.created_at, from: p.title }))), ...St.asg.filter((a) => a.class_id === c.id && !a.deleted).flatMap((a) => (a.files || []).map((f) => ({ ...f, when: a.created_at || a.due_at, from: "Assignment: " + a.title })))];
  if (!posts.length && !files.length) return `<div class="card empty">${svg("materials")}<p>${esc(c.teacher_name || "Your teacher")} hasn't shared materials or announcements in ${esc(c.code)} yet.</p></div>`;
  const ext = (n) => (n.split(".").pop() || "").toLowerCase();
  const col = (e) => ({ pdf: "#c6402b", ppt: "#d9822b", pptx: "#d9822b", doc: "#2f6fd6", docx: "#2f6fd6", xls: "#1f7a4a", xlsx: "#1f7a4a", jpg: "#7a4bc2", jpeg: "#7a4bc2", png: "#7a4bc2" })[e] || "#646b66";
  return (files.length ? `${files.length > 4 ? searchBox("msearch", "", "Search files in " + c.code) : ""}<div class="card"><h3>Files</h3><div class="flist">${files.map((f) => `<button class="frow mfile" data-mat="${esc(f.path)}" data-name="${esc(f.name)}" data-s="${esc((f.name + " " + f.from).toLowerCase())}"><span class="ft" style="background:${col(ext(f.name))}">${esc(ext(f.name).toUpperCase().slice(0, 4) || "FILE")}</span><span class="fn"><b>${esc(f.name)}</b><small>${esc(f.from)} · ${fmt(f.when, { month: "short", day: "numeric" })}</small></span>${svg("file")}</button>`).join("")}</div><p class="small mute nomatch" id="mnone" hidden>No file matches your search.</p></div>` : "")
    + (posts.length ? `<h3 class="subhead">Announcements</h3>` : "") + posts.map((p) => `<article class="card post" style="--c:${esc(c.color || "#24574b")}"><div class="small mute">${fmt(p.created_at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div><h3>${esc(p.title)}</h3>${p.body ? `<p class="pbody">${esc(p.body)}</p>` : ""}${(p.files || []).length ? `<div class="files">${p.files.map((f) => `<button class="att" data-mat="${esc(f.path)}" data-name="${esc(f.name)}">${svg("file")}<span>${esc(f.name)}</span></button>`).join("")}</div>` : ""}</article>`).join("");
}
function roomChat(c) {
  const r = myRoster(c.id);
  if (St.chat.startsWith("group:") && !St.groups.some((g) => "group:" + g.id === St.chat && g.class_id === c.id)) St.chat = "groups";
  if (St.chat === "groups") return groupList(c);
  if (St.chat.startsWith("group:")) return groupChat(c, St.groups.find((g) => "group:" + g.id === St.chat));
  if (!St.photos[c.id]) { St.photos[c.id] = {}; sb.rpc("class_photos", { p_class: c.id }).then(({ data }) => { if (data?.length) { St.photos[c.id] = Object.fromEntries(data.map((x) => [x.user_id, x.avatar])); if (St.room === c.id && St.rtab === "chat") render(); } }); }
  const cleared = +(localStorage.getItem(clearKey(c.id)) || 0);
  const list = threadMsgs(c, r).filter((m) => new Date(m.created_at).getTime() > cleared);
  const locked = St.chat === "class" && c.chat_locked;
  return `<div class="chathead"><div class="seg"><button data-chat="teacher" class="${St.chat === "teacher" ? "on" : ""}">${esc(c.teacher_name || "Teacher")}</button><button data-chat="class" class="${St.chat === "class" ? "on" : ""}">Class</button><button data-chat="groups">Groups</button></div><button class="dots big" data-act="chatmenu" aria-label="Chat options">${svg("dots")}</button></div>
  ${e2eeBar()}${locked ? '<p class="small mute">Only your teacher can post here.</p>' : ""}
  <div class="msgs" id="msgs">${St.moreMsgs?.[c.id] ? `<button class="btn sm older" data-act="older">Show older messages</button>` : ""}${list.map((m) => msgHtml(m, c)).join("") || `<p class="empty">${cleared ? "You cleared this chat. New messages show here." : St.chat === "teacher" ? "Send your teacher a message. Only you and your teacher can see it." : "No messages in the class chat yet."}</p>`}</div>
  ${locked ? "" : `<div class="composer"><div class="cwrap">${composeBar(c)}<div class="crow"><input id="msgin" placeholder="${St.edit ? "Edit your message" : St.chat === "teacher" ? "Message your teacher" : "Message the class"}" autocomplete="off" value="${St.edit ? esc(St.msgs.find((x) => x.id === St.edit)?.body || "") : ""}"><button class="btn pri" data-act="send">${St.edit ? "Save" : "Send"}</button></div></div></div>`}`;
}
const chatSeg = (c) => `<div class="seg"><button data-chat="teacher">${esc(c.teacher_name || "Teacher")}</button><button data-chat="class">Class</button><button data-chat="groups" class="on">Groups</button></div>`;
const groupLink = (g) => `${HERE}#group/${g.invite_token}`;
// Class lists write "Cruz, Mark" or "Mark Cruz"; previews use the first name either way.
const firstName = (n) => { const s = (n || "Classmate").trim(); return (s.includes(",") ? s.split(",")[1] : s).trim().split(/\s+/)[0] || "Classmate"; };
function groupList(c) {
  const gs = St.groups.filter((g) => g.class_id === c.id);
  const last = (g) => St.gmsgs.filter((m) => m.group_id === g.id).slice(-1)[0];
  const rows = gs.map((g) => ({ g, m: last(g) })).sort((a, b) => (b.m?.created_at || b.g.created_at).localeCompare(a.m?.created_at || a.g.created_at));
  return `<div class="chathead">${chatSeg(c)}</div>
  ${rows.length ? `<div class="glist">${rows.map(({ g, m }) => `<button class="grow" data-chat="group:${g.id}"><span class="gav">${svg("group")}</span><span class="gtx"><b>${esc(g.name)}</b><span>${m ? `${m.sender === St.user.id ? "You" : esc(firstName(m.sender_name))}: ${m.locked ? "Encrypted message" : esc(m.body)}` : "No messages yet"}</span></span><small>${fmt(m?.created_at || g.created_at, { month: "short", day: "numeric" })}</small></button>`).join("")}</div>`
    : `<div class="gempty">${svg("group")}<h3>Study with classmates</h3><p>Start a group chat for a project or review, then send its link to classmates in ${esc(c.code)}.</p></div>`}
  ${e2eeBar()}<button class="btn pri wide" data-act="newgroup">${svg("plus")}New group</button>
  <p class="small mute gnote">Only classmates in ${esc(c.code)} can join with a group's link. Your teacher can't see group chats.</p>`;
}
function groupChat(c, g) {
  const list = St.gmsgs.filter((m) => m.group_id === g.id);
  return `<div class="chathead"><button class="btn sm" data-chat="groups" aria-label="All groups">${svg("back")}Groups</button><b class="gtitle">${esc(g.name)}</b><button class="dots big" data-act="groupmenu" aria-label="Group options">${svg("dots")}</button></div>
  ${e2eeBar()}<div class="msgs" id="msgs">${list.map((m) => gmsgHtml(m, c)).join("") || `<p class="empty">No messages yet. Say hi, or share the invite link from the ⋯ menu.</p>`}</div>
  <div class="composer"><div class="cwrap"><div class="crow"><input id="gmsgin" placeholder="Message ${esc(g.name)}" autocomplete="off" maxlength="2000"><button class="btn pri" data-act="gsend">Send</button></div></div></div>`;
}
function gmsgHtml(m, c) {
  const me = m.sender === St.user.id, who = me ? "You" : m.sender_name || "Classmate";
  const pic = me ? St.profile?.avatar : (St.photos[c.id] || {})[m.sender];
  return `<div class="mrow ${me ? "me" : ""}" data-gmid="${m.id}">${avatar(pic, me ? myName() : who, "sm")}<div class="bub ${me ? "me" : ""}">${me ? "" : `<div class="who">${esc(who)}</div>`}${m.locked ? lockedText() : esc(m.body)}<small>${fmt(m.created_at)}</small></div>${me ? `<button class="dots" data-act="gdelmsg" data-id="${m.id}" aria-label="Delete message">${svg("trash")}</button>` : ""}</div>`;
}
const curGroup = () => St.groups.find((g) => "group:" + g.id === St.chat);
async function shareGroup(g) {
  const c = clsOf(g.class_id), url = groupLink(g);
  const text = `Join our group chat "${g.name}" for ${c?.code || "class"} on E-Pandu:`;
  if (navigator.share) { try { await navigator.share({ title: g.name, text, url }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(`${text} ${url}`); notify("ok", "Invite link copied", `Send it to classmates in ${c?.code || "your class"}. Only they can join.`); }
  catch { openSheet(`<h2>Invite link</h2><p class="small mute">Copy this link and send it to classmates in ${esc(c?.code || "your class")}.</p><input class="linkbox" readonly value="${esc(url)}" onfocus="this.select()">`); }
}
// An invite link opened in E-Pandu: show which group it is and let the student join. Signed-out students
// see it right after they sign in.
async function openInvite() {
  const token = St.invite || sessionStorage.getItem("epandu-invite");
  St.invite = null; sessionStorage.removeItem("epandu-invite");
  if (!token || !St.user) return;
  if (location.hash.startsWith("#group/")) history.replaceState(null, "", HERE + "#classes");
  const { data, error } = await sb.rpc("student_group_invite", { p_token: token });
  if (error) return notify("err", "Couldn't open the invite", errText(error), 7000);
  const g = data?.[0];
  if (!g) return;
  if (g.joined) { location.hash = `class/${g.class_id}/chat`; St.chat = "group:" + g.group_id; return; }
  openSheet(`<h2>Join ${esc(g.name)}?</h2><p class="small mute">${esc(g.class_code)} · ${esc(g.class_title)} · ${g.members} member${g.members === 1 ? "" : "s"}</p><p class="small">Only classmates in ${esc(g.class_code)} can join. Your teacher can't see group chats.</p><div class="form"><button class="btn pri wide" data-act="gjoin" data-token="${esc(token)}">Join group</button><button class="btn wide" data-act="closesheet">Not now</button></div>`);
}
const lockedText = () => `<i class="gonetext">${svg("lock")}Can't be shown on this device yet</i>`;
// Shown in every chat: a short note when encryption is on, or what to do when it isn't set up on this device.
function e2eeBar() {
  if (St.e2ee === "ready") return `<p class="e2ee-note">${svg("lock")}Messages are end-to-end encrypted. Only the people in this chat can read them.</p>`;
  const [title, text, btn] = St.e2ee === "recover" ? ["Unlock your messages on this device", "Enter your 6-digit chat PIN.", "Unlock"]
    : St.e2ee === "setup" ? ["Turn on encrypted chat to send messages", "Only the people in each chat will be able to read what you write.", "Turn on"]
    : ["Encrypted chat isn't available right now", "Check your internet connection, then refresh.", ""];
  return `<div class="e2eebar">${svg("lock")}<div><b>${title}</b><span>${text}</span></div>${btn ? `<button class="btn sm pri" data-act="e2ee">${btn}</button>` : `<button class="btn sm" data-act="refresh">Refresh</button>`}</div>`;
}
const pinFields = (label) => `<label>${label}<input id="pin1" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password" placeholder="6 digits"></label><label>Type it again<input id="pin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password" placeholder="6 digits"></label>`;
function e2eeSheet(startOver = false) {
  if (St.e2ee === "recover" && !startOver) return openSheet(`<h2>Unlock your messages</h2><p class="small mute">Enter the 6-digit PIN you chose when you turned on encrypted chat. You only need it once on each phone or browser.</p><form id="e2eef" class="form" novalidate><label>Chat PIN<input id="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" placeholder="6 digits"></label><button class="btn pri wide" data-act="e2eeunlock">Unlock</button></form><button class="linkbtn" data-act="e2eelost">Forgot your PIN?</button>`);
  if (St.e2ee === "setup" || startOver) return openSheet(`<h2>${startOver ? "Choose a new chat PIN" : "Turn on encrypted chat"}</h2>${startOver ? '<p class="small mute">Messages sent to you before now will stay locked on every device. New messages work normally.</p>' : "<p>Your messages are locked on your phone before they're sent, so only the people in each chat can read them: not E-Pandu, not your school.</p>"}<p class="small mute">Choose a 6-digit PIN. You need it to read your messages on another phone or browser, or after signing out. Avoid easy ones like your birthday or 123456.</p><form id="e2eef" class="form" novalidate>${pinFields("Chat PIN")}<button class="btn pri wide" data-act="e2eesetup">${startOver ? "Start over with this PIN" : "Turn on encrypted chat"}</button></form>`);
  return notify("err", "Encrypted chat isn't available right now", "Check your internet connection, then refresh.");
}
const clearKey = (cid) => `guro-cleared-${St.user.id}-${cid}-${St.chat}`;
const threadMsgs = (c, r) => St.msgs.filter((m) => m.class_id === c.id && (St.chat === "teacher" ? m.roster_id === r.id : !m.roster_id));
// Who wrote a message, as this student sees it: "You", the teacher, or a classmate.
function whoOf(m, c) { return m.sender === St.user.id ? "You" : m.from_teacher ? c.teacher_name || "Teacher" : m.sender_name || "Classmate"; }
function msgHtml(m, c) {
  const me = m.sender === St.user.id, who = whoOf(m, c);
  const pic = me ? St.profile?.avatar : m.from_teacher ? c.teacher_avatar : (St.photos[c.id] || {})[m.sender];
  const orig = m.reply_to && St.msgs.find((x) => x.id === m.reply_to);
  const qWho = orig ? whoOf(orig, c) : m.reply_name;
  const quote = m.reply_to || m.reply_body ? `<button class="quote" data-jump="${esc(m.reply_to || "")}"><b>${esc(qWho || "Message")}</b><span>${esc(orig ? (orig.deleted ? "Message deleted" : orig.body) : m.reply_body)}</span></button>` : "";
  return `<div class="mrow ${me ? "me" : ""} ${m.deleted ? "gone" : ""}" data-mid="${m.id}"><span class="swipe-ic">${svg("reply")}</span>${avatar(pic, me ? myName() : who, "sm")}
    <div class="bub ${me ? "me" : ""}">${!me && St.chat === "class" ? `<div class="who">${esc(who)}</div>` : ""}${m.forwarded && !m.deleted ? `<div class="fwd">${svg("forward")}Forwarded</div>` : ""}${m.deleted ? "" : quote}${m.deleted ? `<i class="gonetext">${me ? "You deleted this message" : "This message was deleted"}</i>` : m.locked ? lockedText() : esc(m.body)}<small>${fmt(m.created_at)}${m.edited_at && !m.deleted ? " · edited" : ""}</small></div>
    ${m.deleted || m.locked ? "" : `<button class="dots" data-act="msgmenu" data-id="${m.id}" aria-label="Message options">${svg("dots")}</button>`}</div>`;
}
function composeBar(c) {
  if (St.edit) return `<div class="replybar edit"><div><b>Editing your message</b></div><button class="x" data-act="cancelcompose" aria-label="Cancel">×</button></div>`;
  if (!St.reply) return "";
  return `<div class="replybar"><div><b>Replying to ${esc(whoOf(St.reply, c))}</b><span>${esc(St.reply.body)}</span></div><button class="x" data-act="cancelcompose" aria-label="Cancel reply">×</button></div>`;
}
// The ⋯ menu for one message: Reply, Copy, Edit, Forward and Delete (edit and delete for your own messages).
function openMsgMenu(id, btn) {
  closeMenus();
  const m = St.msgs.find((x) => x.id === id); if (!m) return;
  const mine = m.sender === St.user.id;
  const items = [["reply", "Reply", "reply"], ["copymsg", "Copy text", "copy"], ...(mine ? [["editmsg", "Edit", "edit"]] : []), ["fwdmsg", "Forward", "forward"], ...(mine ? [["delmsg", "Delete", "trash"]] : [])];
  const el = document.createElement("div");
  el.className = "mmenu"; el.id = "mmenu";
  el.innerHTML = items.map(([a, l, ic]) => `<button data-act="${a}" data-id="${id}" class="${a === "delmsg" ? "danger" : ""}">${svg(ic)}${l}</button>`).join("");
  document.body.appendChild(el);
  const r = btn.getBoundingClientRect(), w = 190, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, mine ? r.right - w : r.left)) + "px";
  el.style.top = (r.bottom + h + 8 > innerHeight - 140 ? r.top - h - 6 : r.bottom + 6) + "px";
}
const closeMenus = () => $("mmenu")?.remove();
function startReply(m) { St.reply = m; St.edit = null; render(); $("msgin")?.focus(); }

/* ---------- frame ---------- */
function paintTabs() {
  const un = St.classes.reduce((n, c) => n + unreadOf(c.id), 0);
  const tb = [["classes", "Classes", un], ["news", "Announcements", dueSoon().length], ["profile", "Profile", 0]];
  $("tabs").innerHTML = `<div>${tb.map(([k, l, n]) => `<a href="#${k}" class="${St.tab === k ? "on" : ""}">${k === "profile" ? avatar(St.profile?.avatar, myName(), "tab") : svg(k)}${l}${n ? `<em>${n}</em>` : ""}</a>`).join("")}</div>`;
}
function render() {
  if (!St.user) return authScreen();
  if (St.tab === "offline") return renderOfflineFiles();
  const body = St.room ? room() : { classes, news, profile }[St.tab]();
  $("app").innerHTML = `<div class="shell"><header class="bar"><a class="brand" href="#classes"><div class="mark">${MARK}</div><b>E-Pandu</b></a><a class="mylink" href="#profile" aria-label="Your profile"><span class="small mute">${esc(myName().split(" ")[0])}</span>${avatar(St.profile?.avatar, myName(), "sm")}</a></header>
    <main class="content ${St.room ? "inroom" : ""} ${St.room && St.rtab === "chat" ? "chatting" : ""}" id="content">${!St.room && St.tab === "classes" ? '<a class="btn sm" href="#offline">Saved materials</a>' : ""}${body}</main></div><nav class="tabbar" id="tabs"></nav>`;
  paintTabs();
  applySearch();
  if (St.room && St.rtab === "chat") { localStorage.setItem(seenKey(St.room), String(Date.now())); paintTabs(); scrollTo(0, document.body.scrollHeight); }
}
function route() {
  const h = location.hash.slice(1).split("/");
  St.reply = null; St.edit = null; closeMenus();
  if (h[0] === "group" && h[1]) { St.invite = h[1]; sessionStorage.setItem("epandu-invite", h[1]); St.room = null; St.tab = "classes"; return; }
  if (h[0] === "class" && h[1]) { if (St.room !== h[1]) { St.wq = ""; St.wf = "all"; } St.tab = "classes"; St.room = h[1]; St.rtab = ["grades", "work", "materials", "chat"].includes(h[2]) ? h[2] : "grades"; }
  else { St.room = null; St.tab = ["classes", "news", "profile", "offline"].includes(h[0]) ? h[0] : "classes"; }
}
addEventListener("hashchange", () => { document.querySelectorAll("#toasts .nt.err").forEach((n) => n.remove()); route(); if (St.user && St.invite) void openInvite().then(render); if (St.user) { render(); if (!(St.room && St.rtab === "chat")) scrollTo(0, 0); } });

// Files open inside E-Pandu: pictures and PDFs show in a viewer; other files download with their real name.
const VIEW = { url: null };
const registerWorker = () => navigator.serviceWorker.register(import.meta.env.DEV ? "/sw.js?dev" : "/sw.js?build=" + __BUILD__);
const lessonCache = (id) => "guro-saved-materials-" + id;
const lessonKey = (path) => new URL("/_offline/material/" + encodeURIComponent(path), location.origin);
const assignmentKey = (user) => "guro-offline-assignments-" + user;
const workCache = (user) => "guro-queued-work-" + user;
const queueKey = (id) => new URL("/_offline/work/" + encodeURIComponent(id), location.origin);
const sameUser = (user) => St.user?.id === user;
let sendingWork = false;

function saveOfflineAssignments(user) {
  if (!sameUser(user)) return;
  const assignments = St.asg.flatMap((a) => {
    const classroom = St.classes.find((c) => c.id === a.class_id);
    const roster = myRoster(a.class_id);
    const submission = St.subs.find((s) => s.assignment_id === a.id && s.roster_id === roster?.id);
    if (!classroom || !roster || a.deleted) return [];
    return [{ id: a.id, title: a.title, instructions: a.instructions, due: a.due_at, classCode: classroom.code,
      classId: a.class_id, rosterId: roster.id, graded: submission?.score != null }];
  });
  try { localStorage.setItem(assignmentKey(user), JSON.stringify(assignments)); } catch { /* storage can be full */ }
}

function offlineAssignments(user) {
  try { return JSON.parse(localStorage.getItem(assignmentKey(user)) || "[]"); }
  catch { return []; }
}

async function sendQueuedWork() {
  const user = St.user?.id;
  if (!user || !navigator.onLine || sendingWork || !("caches" in window)) return;
  sendingWork = true;
  const send = async () => {
    if (!sameUser(user)) return;
    const cache = await caches.open(workCache(user));
    const keys = await cache.keys();
    if (!keys.length) return;
    await loadAll();
    for (const key of keys) {
      if (!sameUser(user) || !navigator.onLine) return;
      const entry = await cache.match(key);
      if (!entry) continue;
      const form = await entry.formData();
      const { id, batch, classId, rosterId, title } = JSON.parse(form.get("assignment"));
      if (!St.classes.some((c) => c.id === classId) || myRoster(classId)?.id !== rosterId ||
          !St.asg.some((a) => a.id === id && a.class_id === classId && !a.deleted)) continue;
      const previous = St.subs.find((s) => s.assignment_id === id && s.roster_id === rosterId);
      const files = form.getAll("files");
      const uploads = files.map((file, i) => ({
        name: file.name, size: file.size,
        path: `${classId}/${id}/${rosterId}/${batch}-${i}-${file.name.replace(/[^\w.\- ()]+/g, "_")}`,
      }));
      const alreadySent = uploads.every((file, i) => previous?.files?.[i]?.path === file.path);
      if (!alreadySent && previous?.score != null) continue;
      if (!alreadySent) {
        for (const [i, file] of files.entries()) {
          if (!sameUser(user)) return;
          const { error } = await sb.storage.from("work").upload(uploads[i].path, file, { upsert: false });
          if (error && ![409, "409", "Duplicate", "ResourceAlreadyExists"].includes(error.statusCode ?? error.status)) throw error;
        }
        if (!sameUser(user)) return;
        const { error } = await sb.from("submissions").upsert({ assignment_id: id, roster_id: rosterId, class_id: classId, files: uploads }, { onConflict: "assignment_id,roster_id" });
        if (error) throw error;
      }
      if ((await cache.match(key))?.headers.get("X-Guro-Batch") === batch) await cache.delete(key);
      notify("ok", "Work handed in", title);
    }
    if (sameUser(user)) { await loadAll(); render(); }
  };
  try {
    if (navigator.locks) await navigator.locks.request(workCache(user), send);
    else await send();
  } catch (error) {
    if (sameUser(user)) notify("err", "Work is still saved on this device", errText(error), 7000);
  } finally {
    sendingWork = false;
  }
}

async function renderOfflineFiles() {
  const user = St.user.id;
  const app = $("app");
  app.innerHTML = `<div class="shell"><main class="content"><a class="back" href="#classes">All classes</a><h1>Saved materials</h1><div id="saved-materials" class="card">Loading saved files…</div><h2>Assignments</h2><div id="offline-work"></div></main></div>`;
  const list = $("saved-materials");
  const work = $("offline-work");
  try {
    const cache = await caches.open(workCache(user));
    const keys = new Set((await cache.keys()).map((key) => key.url));
    if (!sameUser(user) || !work.isConnected) return;
    const assignments = offlineAssignments(user);
    work.innerHTML = assignments.map((a) => {
      const queued = keys.delete(queueKey(a.id).href);
      return `<article class="card"><b>${esc(a.title)}</b><div class="small mute">${esc(a.classCode)}${a.due ? " · Due " + fmt(a.due) : ""}</div>${a.instructions ? `<p class="small">${esc(a.instructions)}</p>` : ""}
        ${queued ? `<p class="small">Saved on this device · Awaiting delivery</p><button class="btn sm" data-act="discard-queued" data-id="${esc(a.id)}">Discard queued work</button>` : a.graded ? "" : `<label class="drop"><input type="file" data-up="${esc(a.id)}" multiple>Attach work<span class="small">Up to ${MAX_FILE_MB} MB per file</span></label>`}</article>`;
    }).join("") || '<p class="small mute">Assignments from your last sync will appear here.</p>';
    if (keys.size) work.insertAdjacentHTML("beforeend", '<p class="small mute">Some queued work is for assignments that are no longer available.</p>');
    if ((await cache.keys()).length) work.insertAdjacentHTML("afterbegin", '<button class="btn sm" data-act="send-queued">Retry sending queued work</button>');
  } catch {
    if (work.isConnected) work.textContent = "Offline assignments are unavailable on this device.";
  }
  try {
    const cache = await caches.open(lessonCache(user));
    const keys = await cache.keys();
    const files = await Promise.all(keys.map(async (key) => ({
      path: decodeURIComponent(new URL(key.url).pathname.split("/").pop()),
      name: decodeURIComponent((await cache.match(key))?.headers.get("X-Guro-Name") || "File"),
    })));
    if (St.user?.id !== user || !list.isConnected) return;
    list.innerHTML = files.map(({ path, name }) => `<div class="row between"><button class="btn" data-act="open-saved" data-path="${esc(path)}" data-name="${esc(name)}">${esc(name)}</button><button class="btn sm" data-act="remove-saved" data-path="${esc(path)}" aria-label="Remove ${esc(name)}">Remove</button></div>`).join("") || "Files you save for offline use will appear here.";
  } catch {
    if (list.isConnected) list.textContent = "Saved files are unavailable on this device.";
  }
}
async function openFile(bucket, path, name, saved = false) {
  const user = St.user?.id;
  let data;
  if (saved) {
    const file = await (await caches.open(lessonCache(user))).match(lessonKey(path));
    if (!file) throw new Error("This file is no longer saved on this device.");
    data = await file.blob();
  } else {
    const result = await sb.storage.from(bucket).download(path);
    if (result.error) throw result.error;
    data = result.data;
  }
  if (!user || St.user?.id !== user) return;
  name = name || path.split("/").pop().replace(/^\d+-/, "");
  const ext = (name.split(".").pop() || "").toLowerCase();
  const type = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", txt: "text/plain" }[ext] || data.type || "application/octet-stream";
  if (VIEW.url) URL.revokeObjectURL(VIEW.url);
  VIEW.url = URL.createObjectURL(new Blob([data], { type }));
  VIEW.name = name;
  VIEW.lesson = bucket === "materials" && !saved ? { user, data, path, name } : null;
  const kb = data.size < 1048576 ? Math.max(1, Math.round(data.size / 1024)) + " KB" : (data.size / 1048576).toFixed(1) + " MB";
  const phone = matchMedia("(max-width: 700px)").matches;
  let body;
  if (type.startsWith("image/")) body = `<div class="viewer"><img src="${VIEW.url}" alt="${esc(name)}"></div>`;
  else if (type === "application/pdf" && !phone) body = `<div class="viewer pdf"><iframe src="${VIEW.url}" title="${esc(name)}"></iframe></div>`;
  else if (type === "text/plain") body = `<div class="viewer"><pre>${esc((await data.text()).slice(0, 100000))}</pre></div>`;
  else body = `<div class="viewer none">${svg("file")}<p class="small mute">${type === "application/pdf" ? "Open it to read it on this phone, or save it." : "This kind of file opens in its own app (Word, PowerPoint, Excel…). Save it, then open it."}</p></div>`;
  openSheet(`<div class="vhead"><span class="ft" style="background:#646b66">${esc(ext.toUpperCase().slice(0, 4) || "FILE")}</span><div><b>${esc(name)}</b><small class="mute">${kb}</small></div></div>${body}
    <div class="row nowrap">${type === "application/pdf" && phone ? `<a class="btn pri wide" href="${VIEW.url}" target="_blank" rel="noopener">Open</a>` : ""}<a class="btn ${type === "application/pdf" && phone ? "" : "pri"} wide" href="${VIEW.url}" download="${esc(name)}">${svg("download")}Save to this device</a></div>`);
  if (VIEW.lesson && "caches" in window) {
    $("sheet")?.querySelector(".sheet").insertAdjacentHTML("beforeend", '<button class="btn wide" data-act="save-offline">Save for offline in E-Pandu</button>');
  }
  $("sheet")?.classList.add("wide");
}

function openSheet(html) {
  closeSheet();
  const el = document.createElement("div");
  el.className = "sheet-bg"; el.id = "sheet";
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="x" data-act="closesheet" aria-label="Close">×</button>${html}</div>`;
  el.addEventListener("click", (e) => { if (e.target === el) closeSheet(); });
  document.body.appendChild(el);
  setTimeout(() => el.querySelector("input")?.focus(), 50);
}
const closeSheet = () => $("sheet")?.remove();

// Square-crop and shrink a photo to a small JPEG so it loads fast everywhere.
async function shrinkPhoto(file) {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height), out = 320;
  const cv = document.createElement("canvas"); cv.width = cv.height = out;
  cv.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
  return cv.toDataURL("image/jpeg", 0.82);
}
// Phone photos of written work are often 4-8 MB. Resize big pictures (to 1800 px, still very readable) so
// uploads are quicker on mobile data and storage lasts much longer. Other files go up unchanged.
async function shrinkUpload(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size < 1200000) return file;
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(img.width, img.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}
async function saveProfile(patch) {
  const { data, error } = await sb.from("profiles").upsert({ id: St.user.id, display_name: St.profile?.display_name || "", avatar: St.profile?.avatar || "", ...patch, updated_at: new Date().toISOString() }).select().single();
  if (error) throw error;
  St.profile = data;
}

/* ---------- sign in ---------- */
let mode = "up";
function authScreen() {
  $("app").innerHTML = `<div class="auth"><div class="board"><div class="mark">${MARK}</div><h1>E-Pandu for students</h1><p>See announcements from your teachers, your own grades and attendance, hand in work and message your teacher.</p></div>
  <div class="seg"><button data-mode="up" class="${mode === "up" ? "on" : ""}">Create account</button><button data-mode="in" class="${mode === "in" ? "on" : ""}">Sign in</button></div>
  <form id="authform" novalidate><label>Email<input id="a_email" type="email" autocomplete="email" autocapitalize="off"></label><label>Password<input id="a_pw" type="password" autocomplete="${mode === "up" ? "new-password" : "current-password"}" placeholder="${mode === "up" ? "At least 8 characters" : ""}"></label><div class="err" id="aerr" hidden></div><button class="btn pri wide" id="abtn" type="submit">${mode === "up" ? "Create account" : "Sign in"}</button>${mode === "in" ? '<button class="btn wide" type="button" data-act="forgot">Forgot your password?</button>' : ""}</form>
  <ol class="steps"><li><b>Make your account</b><span>Use an email you can open on this phone.</span></li><li><b>Join your class</b><span>Enter the class code from your teacher and your student number.</span></li><li><b>Wait for approval</b><span>Your teacher checks your name, then your grades, work and chat appear.</span></li></ol><p class="small mute teacherlink">Are you a teacher? <a href="/download">Get E-Pandu for your computer</a></p></div>`;
  $("authform").onsubmit = (e) => {
    e.preventDefault();
    const email = $("a_email").value.trim(), pw = $("a_pw").value, err = $("aerr");
    const show = (m) => { err.textContent = m; err.hidden = false; };
    if (!/^\S+@\S+\.\S+$/.test(email)) return show("Enter a valid email.");
    if (mode === "up" && pw.length < 8) return show("Use a password of at least 8 characters.");
    busy($("abtn"), mode === "up" ? "Creating account" : "Signing in", async () => {
      const r = mode === "up" ? await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: HERE } }) : await sb.auth.signInWithPassword({ email, password: pw });
      if (r.error) {
        const m = r.error.message || "";
        if (/not confirmed/i.test(m)) return checkEmail(email, true);
        return show(m === "Invalid login credentials" ? "The email or password is wrong." : /already registered/i.test(m) ? "That email already has an account. Choose Sign in." : /rate limit/i.test(m) ? "Too many emails were sent just now. Wait a few minutes and try again." : m);
      }
      if (!r.data.session) return checkEmail(email, false);
      St.user = r.data.user;
      await loadAll(); render();
      await openInvite(); render();
      void sendQueuedWork();
      notify("ok", mode === "up" ? "Account created" : "Welcome back!", mode === "up" ? "Now join your class with its code." : "");
    });
  };
}

/* ---------- email confirmation, password reset and links from email ---------- */
function checkEmail(email, notYet) {
  mode = "in";
  $("app").innerHTML = `<div class="auth"><div class="board"><div class="mark">${MARK}</div><h1>${notYet ? "Confirm your email first" : "Check your email"}</h1><p>${notYet ? "Your account isn't confirmed yet." : "Your account is almost ready."} We sent a link to <b>${esc(email)}</b>. Open it and tap <b>Confirm</b>, then come back here and sign in.</p></div>
  <div class="card small mute">Can't find it? Look in Spam or Promotions. The link works once.</div>
  <button class="btn pri wide" data-act="tosignin">I've confirmed, sign in</button>
  <button class="btn wide" data-act="resend" data-email="${esc(email)}">Send the email again</button></div>`;
}
async function resend(email, btn) {
  busy(btn, "Sending", async () => {
    const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: HERE } });
    if (error) return notify("err", "Couldn't send it", /rate limit|seconds/i.test(error.message) ? "Wait a minute before asking for another email." : errText(error));
    notify("ok", "Email sent", `Check ${email} for the new link.`);
  });
}
function messageScreen(title, body, button = "") {
  $("app").innerHTML = `<div class="auth"><div class="board"><div class="mark">${MARK}</div><h1>${title}</h1><p>${body}</p></div>${button}</div>`;
}
function newPasswordScreen(forTeacher) {
  $("app").innerHTML = `<div class="auth"><div class="board"><div class="mark">${MARK}</div><h1>Choose a new password</h1><p>Type it twice. Use at least 8 characters.</p></div>
  <form id="pwform" novalidate><label>New password<input id="p1" type="password" autocomplete="new-password"></label><label>Type it again<input id="p2" type="password" autocomplete="new-password"></label><div class="err" id="perr" hidden></div><button class="btn pri wide" id="pbtn" type="submit">Save new password</button></form></div>`;
  $("pwform").onsubmit = (e) => {
    e.preventDefault();
    const a = $("p1").value, b = $("p2").value, err = $("perr");
    const show = (m) => { err.textContent = m; err.hidden = false; };
    if (a.length < 8) return show("Use at least 8 characters.");
    if (a !== b) return show("The two passwords don't match.");
    busy($("pbtn"), "Saving", async () => {
      const { error } = await sb.auth.updateUser({ password: a });
      if (error) return show(/different from the old/i.test(error.message) ? "Choose a password different from your old one." : errText(error));
      notify("ok", "Password changed", forTeacher ? "Sign in to E-Pandu on your computer with it." : "You're signed in.");
      if (forTeacher) { await sb.auth.signOut({ scope: "local" }); return messageScreen("Password changed", "Go back to <b>E-Pandu on your computer</b> and sign in with your new password. You can close this page."); }
      St.user = (await sb.auth.getUser()).data.user; await loadAll(); render();
    });
  };
}
function linkError() {
  const code = LANDING.hash.get("error_code") || LANDING.q.get("error_code"), d = LANDING.hash.get("error_description") || LANDING.q.get("error_description");
  if (!code && !d) return false;
  notify("err", "That link didn't work", code === "otp_expired" ? "It has expired or was already used. Sign in, and ask for a new email if you need one." : (d || "").replace(/\+/g, " "), 9000);
  return true;
}

/* ---------- events ---------- */
document.addEventListener("click", async (e) => {
  if (!e.target.closest("#mmenu,[data-act=msgmenu]")) closeMenus();
  const jump = e.target.closest("[data-jump]");
  if (jump?.dataset.jump) { const el = document.querySelector(`[data-mid="${jump.dataset.jump}"]`); if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200); } return; }
  const t = e.target.closest("[data-act],[data-mode],[data-chat],[data-mat],[data-work],[data-feed],[data-wf],[data-dl]");
  if (!t) return;
  const d = t.dataset;
  if (d.mode) { mode = d.mode; return authScreen(); }
  if (d.act === "tosignin") { mode = "in"; return authScreen(); }
  if (d.act === "resend") return resend(d.email, t);
  if (d.chat) { St.chat = d.chat; St.reply = null; St.edit = null; return render(); }
  if (d.feed) { St.feed = d.feed; return render(); }
  if (d.wf) { St.wf = d.wf; return render(); }
  if (d.dl) { St.dl = d.dl; return render(); }
  if (d.mat || d.work) return busy(t, "Opening", () => openFile(d.mat ? "materials" : "work", d.mat || d.work, d.name));
  switch (d.act) {
    case "joinform": return openSheet(`<h2>Join a class</h2><p class="small mute">Ask your teacher for the class code. Use your student number exactly as the school gave it. Your teacher approves you before the class opens.</p>${joinFields()}`);
    case "closesheet": return closeSheet();
    case "older": return busy(t, "Loading", async () => { const y = document.body.scrollHeight - scrollY; await loadOlder(St.room); render(); scrollTo(0, document.body.scrollHeight - y); });
    case "pushon": return busy(t, "", async () => { try { await enablePush(); } catch (x) { notify("err", "Couldn't turn on notifications", errText(x), 7000); } });
    case "pushoff": return busy(t, "", disablePush);
    case "pushlater": localStorage.setItem("guro-push-later", "1"); render(); return notify("info", "You can turn them on later", "In Profile → Settings.");
    case "msgmenu": return openMsgMenu(d.id, t);
    case "reply": closeMenus(); return startReply(St.msgs.find((x) => x.id === d.id));
    case "cancelcompose": St.reply = null; St.edit = null; return render();
    case "copymsg": { closeMenus(); const m = St.msgs.find((x) => x.id === d.id); try { await navigator.clipboard.writeText(m.body); notify("ok", "Copied"); } catch { notify("err", "Couldn't copy"); } return; }
    case "editmsg": closeMenus(); St.edit = d.id; St.reply = null; render(); { const i = $("msgin"); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); } return;
    case "delmsg": closeMenus(); return openSheet(`<h2>Delete this message?</h2><p class="small mute">It's removed for everyone in this chat. They'll see "This message was deleted".</p><div class="form"><button class="btn wide danger" data-act="delmsgok" data-id="${d.id}">Delete for everyone</button><button class="btn wide" data-act="closesheet">Cancel</button></div>`);
    case "delmsgok": return busy(t, "Deleting", async () => {
      const { data, error } = await sb.from("messages").update({ deleted: true }).eq("id", d.id).select().single();
      if (error) throw error;
      await openMsg(data);
      St.msgs = St.msgs.map((x) => (x.id === data.id ? data : x)); closeSheet(); render(); notify("ok", "Message deleted");
    });
    case "fwdmsg": {
      closeMenus();
      const m = St.msgs.find((x) => x.id === d.id);
      const targets = St.classes.flatMap((c) => [{ c, roster: myRoster(c.id)?.id, label: c.teacher_name || "Teacher" }, ...(c.chat_locked ? [] : [{ c, roster: null, label: "Class chat" }])]);
      return openSheet(`<h2>Forward to…</h2><div class="quote static"><span>${esc(m.body)}</span></div><div class="fwdlist">${targets.map((x) => `<button class="frow" data-act="fwdto" data-id="${m.id}" data-cls="${x.c.id}" data-roster="${x.roster || ""}" style="--c:${esc(x.c.color)}"><span class="ft" style="background:${esc(x.c.color)}">${esc(x.c.code.slice(0, 6))}</span><span class="fn"><b>${esc(x.label)}</b><small>${esc(x.c.code)} · ${esc(x.c.title)}</small></span>${svg("forward")}</button>`).join("")}</div>`);
    }
    case "fwdto": if (St.e2ee !== "ready") return e2eeSheet(); return busy(t, "Sending", async () => {
      const m = St.msgs.find((x) => x.id === d.id);
      const conv = d.roster ? "p:" + d.roster : "c:" + d.cls;
      const { data, error } = await sb.from("messages").insert({ class_id: d.cls, roster_id: d.roster || null, body: await seal(m.body, conv), forwarded: true }).select().single();
      if (error) throw error;
      await openMsg(data);
      St.msgs.push(data); closeSheet();
      const c = clsOf(d.cls); notify("ok", "Forwarded", `To ${d.roster ? c.teacher_name || "your teacher" : "the " + c.code + " class chat"}.`);
      render();
    });
    case "chatmenu": {
      const c = clsOf(St.room);
      return openSheet(`<h2>${St.chat === "teacher" ? esc(c.teacher_name || "Teacher") : "Class chat"}</h2><p class="small mute">${esc(c.code)} · ${esc(c.title)}</p><div class="form"><button class="btn wide" data-act="refresh">${svg("refresh")}Check for new messages</button><button class="btn wide danger" data-act="clearchat">${svg("trash")}Delete this chat</button></div>`);
    }
    case "clearchat": return openSheet(`<h2>Delete this chat?</h2><p class="small mute">The messages are removed from your view. ${St.chat === "teacher" ? "Your teacher" : "Your classmates and teacher"} still see them. New messages will still show.</p><div class="form"><button class="btn wide danger" data-act="clearchatok">Delete chat</button><button class="btn wide" data-act="closesheet">Cancel</button></div>`);
    case "clearchatok": localStorage.setItem(clearKey(St.room), String(Date.now())); closeSheet(); render(); return notify("ok", "Chat deleted", "Only from your view.");
    case "reload": return location.reload();
    case "e2ee": return e2eeSheet();
    case "e2eesetup": {
      e.preventDefault();
      const a = $("pin1").value.trim(), b = $("pin2").value.trim();
      if (!/^\d{6}$/.test(a)) { $("pin1").classList.add("bad"); return notify("err", "Use exactly 6 digits for your PIN"); }
      if (a !== b) { $("pin2").classList.add("bad"); return notify("err", "The two PINs don't match", "Type the same 6 digits in both boxes."); }
      if (/^(\d)\1{5}$/.test(a) || "0123456789".includes(a) || "9876543210".includes(a)) { $("pin1").classList.add("bad"); return notify("err", "Choose a harder PIN", "Avoid repeated or consecutive digits like 111111 or 123456."); }
      return busy(t, "Turning on", async () => {
        await St.keys.setup(a);
        St.e2ee = "ready"; closeSheet(); await loadAll(); render();
        notify("ok", "Encrypted chat is on", "Remember your PIN. You need it on a new phone or after signing out.");
      });
    }
    case "e2eeunlock": {
      e.preventDefault();
      return busy(t, "Unlocking", async () => {
        await St.keys.recover($("pin").value.trim());
        St.e2ee = "ready"; closeSheet(); await loadAll(); render(); notify("ok", "Messages unlocked");
      });
    }
    case "e2eelost": return e2eeSheet(true);
    case "newgroup": return openSheet(`<h2>New group chat</h2><p class="small mute">For ${esc(clsOf(St.room)?.code || "this class")}. You'll get a link to send to classmates.</p><form id="gnew" class="form" novalidate><label>Group name<input id="g_name" maxlength="60" placeholder="e.g. Thesis group" autocomplete="off"></label><button class="btn pri wide" data-act="gcreate">Create group</button></form>`);
    case "gcreate": {
      e.preventDefault();
      const name = $("g_name").value.trim();
      if (!name) { $("g_name").classList.add("bad"); return notify("err", "Give your group a name"); }
      return busy(t, "Creating", async () => {
        const { data, error } = await sb.rpc("create_student_group", { p_class: St.room, p_name: name });
        if (error) throw error;
        St.groups.push(data); St.chat = "group:" + data.id; listen(St.classes.map((c) => c.id));
        render();
        openSheet(`<h2>Invite classmates</h2><p class="small mute">Send this link to classmates in ${esc(clsOf(data.class_id)?.code || "your class")}. Only they can join.</p><input class="linkbox" readonly value="${esc(groupLink(data))}" onfocus="this.select()"><div class="form"><button class="btn pri wide" data-act="ginvite">${svg("share")}Share invite link</button><button class="btn wide" data-act="closesheet">Later</button></div>`);
        notify("ok", "Group created", data.name);
      });
    }
    case "ginvite": { const g = curGroup(); closeSheet(); return g && shareGroup(g); }
    case "gjoin": return busy(t, "Joining", async () => {
      const { data: gid, error } = await sb.rpc("join_student_group", { p_token: d.token });
      if (error) throw error;
      await loadGroups(St.classes.map((c) => c.id)); listen(St.classes.map((c) => c.id));
      const g = St.groups.find((x) => x.id === gid);
      closeSheet();
      if (!g) return notify("err", "Couldn't open the group", "Refresh and try again.");
      St.chat = "group:" + g.id; location.hash = `class/${g.class_id}/chat`; render();
      notify("ok", `You joined ${g.name}`);
    });
    case "groupmenu": {
      const g = curGroup(), c = clsOf(St.room); if (!g) return;
      const mine = g.owner === St.user.id;
      return openSheet(`<h2>${esc(g.name)}</h2><p class="small mute">${esc(c.code)} · ${esc(c.title)}</p><div class="form"><button class="btn wide" data-act="ginvite">${svg("share")}Share invite link</button><button class="btn wide" data-act="gmembers">${svg("group")}Members</button>${mine ? `<button class="btn wide" data-act="greset">${svg("link")}Make a new link</button>` : ""}<button class="btn wide" data-act="refresh">${svg("refresh")}Check for new messages</button><button class="btn wide danger" data-act="gleave">${svg("leave")}Leave group</button>${mine ? `<button class="btn wide danger" data-act="gdelete">${svg("trash")}Delete group</button>` : ""}</div>`);
    }
    case "gmembers": return busy(t, "Loading", async () => {
      const g = curGroup(); const { data, error } = await sb.rpc("student_group_members_list", { p_group: g.id });
      if (error) throw error;
      const mine = g.owner === St.user.id;
      openSheet(`<h2>Members</h2><p class="small mute">${data.length} in ${esc(g.name)}</p><div class="mlist">${data.map((x) => `<div class="mline"><span class="avatar sm">${esc(initials(x.name))}</span><span>${esc(x.user_id === St.user.id ? "You" : x.name)}${x.is_owner ? ' <span class="tag">Started the group</span>' : ""}</span>${mine && !x.is_owner ? `<button class="btn sm danger" data-act="gremove" data-user="${x.user_id}" data-name="${esc(x.name)}">Remove</button>` : ""}</div>`).join("")}</div>`);
    });
    case "gremove": return openSheet(`<h2>Remove ${esc(d.name)}?</h2><p class="small mute">They leave the group and can't rejoin with its link.</p><div class="form"><button class="btn wide danger" data-act="gremoveok" data-user="${esc(d.user)}">Remove</button><button class="btn wide" data-act="closesheet">Cancel</button></div>`);
    case "gremoveok": return busy(t, "Removing", async () => {
      const { error } = await sb.rpc("remove_student_group_member", { p_group: curGroup().id, p_user: d.user });
      if (error) throw error;
      closeSheet(); notify("ok", "Member removed");
    });
    case "greset": return openSheet(`<h2>Make a new link?</h2><p class="small mute">The old link stops working. People already in the group stay in it.</p><div class="form"><button class="btn pri wide" data-act="gresetok">Make a new link</button><button class="btn wide" data-act="closesheet">Cancel</button></div>`);
    case "gresetok": return busy(t, "Changing", async () => {
      const g = curGroup(); const { data, error } = await sb.rpc("reset_student_group_link", { p_group: g.id });
      if (error) throw error;
      g.invite_token = data; closeSheet(); notify("ok", "New link made", "The old link no longer works.");
      return shareGroup(g);
    });
    case "gleave": { const g = curGroup(); return openSheet(`<h2>Leave ${esc(g.name)}?</h2><p class="small mute">${g.owner === St.user.id ? "Another member takes over the group. " : ""}You can rejoin later with its link.</p><div class="form"><button class="btn wide danger" data-act="gleaveok">Leave group</button><button class="btn wide" data-act="closesheet">Cancel</button></div>`); }
    case "gleaveok": return busy(t, "Leaving", async () => {
      const g = curGroup(); const { error } = await sb.rpc("leave_student_group", { p_group: g.id });
      if (error) throw error;
      St.groups = St.groups.filter((x) => x.id !== g.id); St.chat = "groups"; closeSheet(); render(); notify("ok", `You left ${g.name}`);
    });
    case "gdelete": { const g = curGroup(); return openSheet(`<h2>Delete ${esc(g.name)}?</h2><p class="small mute">The group and all its messages are deleted for everyone. This can't be undone.</p><div class="form"><button class="btn wide danger" data-act="gdeleteok">Delete group</button><button class="btn wide" data-act="closesheet">Cancel</button></div>`); }
    case "gdeleteok": return busy(t, "Deleting", async () => {
      const g = curGroup(); const { error } = await sb.rpc("delete_student_group", { p_group: g.id });
      if (error) throw error;
      St.groups = St.groups.filter((x) => x.id !== g.id); St.gmsgs = St.gmsgs.filter((m) => m.group_id !== g.id); St.chat = "groups"; closeSheet(); render(); notify("ok", "Group deleted");
    });
    case "gsend": {
      const body = $("gmsgin").value.trim(), g = curGroup();
      if (!body || !g) return;
      if (St.e2ee !== "ready") return e2eeSheet();
      return busy(t, "", async () => {
        const { data, error } = await sb.from("student_group_messages").insert({ group_id: g.id, body: await seal(body, "g:" + g.id) }).select().single();
        if (error) throw error;
        await openMsg(data);
        if (!St.gmsgs.some((x) => x.id === data.id)) St.gmsgs.push(data);
        render(); $("gmsgin")?.focus();
      });
    }
    case "gdelmsg": return openSheet(`<h2>Delete this message?</h2><p class="small mute">It's removed for everyone in the group.</p><div class="form"><button class="btn wide danger" data-act="gdelmsgok" data-id="${esc(d.id)}">Delete</button><button class="btn wide" data-act="closesheet">Cancel</button></div>`);
    case "gdelmsgok": return busy(t, "Deleting", async () => {
      const { error } = await sb.from("student_group_messages").delete().eq("id", d.id);
      if (error) throw error;
      St.gmsgs = St.gmsgs.filter((m) => m.id !== d.id); closeSheet(); render();
    });
    case "join": {
      const code = $("j_code").value.trim(), no = $("j_no").value.trim();
      if (!code) { $("j_code").classList.add("bad"); return notify("err", "Enter the class code"); }
      if (!no) { $("j_no").classList.add("bad"); return notify("err", "Enter your student number"); }
      return busy(t, "Joining", async () => {
        const { data, error } = await sb.rpc("join_class", { p_code: code, p_student_no: no });
        if (error) throw error;
        await loadAll(); closeSheet();
        if (data.approved) { location.hash = `class/${data.class_id}/grades`; render(); return notify("ok", `You're in ${data.code}`, `${data.title}. Welcome back, ${data.name.split(" ")[0]}!`); }
        location.hash = "classes"; render();
        notify("ok", "Request sent", `Your teacher will approve you for ${data.code}. Check back soon.`, 6000);
      });
    }
    case "send": {
      const body = $("msgin").value.trim(), c = clsOf(St.room), r = myRoster(c.id);
      if (!body) return;
      if (St.e2ee !== "ready") return e2eeSheet();
      if (body.length > 4000) return notify("err", "That message is too long", "Keep it under 4,000 characters, or send it in parts.");
      return busy(t, "", async () => {
        if (St.edit) {
          const orig = St.msgs.find((x) => x.id === St.edit);
          const { data, error } = await sb.from("messages").update({ body: await seal(body, convOf(orig)) }).eq("id", St.edit).select().single();
          if (error) throw error;
          await openMsg(data);
          St.msgs = St.msgs.map((x) => (x.id === data.id ? data : x)); St.edit = null; render();
          return notify("ok", "Message edited");
        }
        const conv = St.chat === "teacher" ? "p:" + r.id : "c:" + c.id;
        const { data, error } = await sb.from("messages").insert({ class_id: c.id, roster_id: St.chat === "teacher" ? r.id : null, body: await seal(body, conv), reply_to: St.reply?.id || null }).select().single();
        if (error) throw error;
        await openMsg(data);
        if (!St.msgs.some((x) => x.id === data.id)) St.msgs.push(data);
        St.reply = null; render(); $("msgin")?.focus();
      });
    }
    case "savename": {
      const n = $("pname").value.trim().replace(/\s+/g, " ");
      return busy(t, "Saving", async () => { await saveProfile({ display_name: n }); render(); notify("ok", "Name saved", n || "Using the name on your class list."); });
    }
    case "rmphoto": return busy(t, "Removing", async () => { await saveProfile({ avatar: "" }); render(); notify("ok", "Photo removed"); });
    case "pwform": return openSheet(`<h2>Change your password</h2><p class="small mute">Use at least 8 characters.</p><form id="pwchange" class="form" novalidate><label>New password<input id="np1" type="password" autocomplete="new-password"></label><label>Type it again<input id="np2" type="password" autocomplete="new-password"></label><div class="err" id="nperr" hidden></div><button class="btn pri wide" id="npbtn" type="submit">Save new password</button></form>`);
    case "theme": { const dk = !document.documentElement.classList.contains("dark"); document.documentElement.classList.toggle("dark", dk); document.documentElement.classList.toggle("light", !dk); localStorage.setItem("guro-student-theme", dk ? "dark" : "light"); return render(); }
    case "refresh": return busy(t, "Refreshing", async () => { await loadAll(); render(); notify("ok", "Up to date"); });
    case "save-offline": {
      const lesson = VIEW.lesson;
      if (!lesson || lesson.user !== St.user?.id) return;
      return busy(t, "Saving", async () => {
        const cache = await caches.open(lessonCache(lesson.user));
        await cache.put(lessonKey(lesson.path), new Response(lesson.data, {
          headers: { "Content-Type": lesson.data.type || "application/octet-stream", "X-Guro-Name": encodeURIComponent(lesson.name) },
        }));
        notify("ok", "Saved for offline", "Open it from Saved materials.");
      });
    }
    case "open-saved": return busy(t, "Opening", () => openFile("materials", d.path, d.name, true));
    case "send-queued": return navigator.onLine ? sendQueuedWork() : notify("info", "Waiting for internet");
    case "discard-queued": return busy(t, "Removing", async () => {
      const user = St.user.id;
      const discard = async () => {
        await (await caches.open(workCache(user))).delete(queueKey(d.id));
        if (sameUser(user)) render();
      };
      if (navigator.locks) await navigator.locks.request(workCache(user), discard);
      else if (!sendingWork) await discard();
    });
    case "remove-saved": return busy(t, "Removing", async () => {
      await (await caches.open(lessonCache(St.user.id))).delete(lessonKey(d.path));
      if (St.user && St.tab === "offline") render();
    });
    case "signout": {
      const user = St.user.id;
      const { error } = await sb.auth.signOut();
      if (error) return notify("err", "Couldn't sign out", errText(error));
      await St.keys?.forget(); St.keys = null; St.e2ee = null;
      if ("caches" in window) await caches.delete(lessonCache(user)).catch(() => {});
      St.user = null; location.hash = ""; return render();
    }
    case "forgot": { const email = $("a_email").value.trim(); if (!email) return notify("err", "Enter your email first"); const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: HERE }); return error ? notify("err", "Couldn't send", errText(error)) : notify("ok", "Check your email", "We sent a link to reset your password."); }
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "csearch") { St.q = e.target.value; applySearch(); }
  if (e.target.id === "wsearch") { St.wq = e.target.value; applySearch(); }
  if (e.target.id === "msearch") applySearch();
});
document.addEventListener("submit", (e) => {
  if (e.target.id !== "pwchange") return;
  e.preventDefault();
  const a = $("np1").value, b = $("np2").value, err = $("nperr");
  const show = (m) => { err.textContent = m; err.hidden = false; };
  if (a.length < 8) return show("Use at least 8 characters.");
  if (a !== b) return show("The two passwords don't match.");
  busy($("npbtn"), "Saving", async () => {
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) return show(/different from the old/i.test(error.message) ? "Choose a password different from your old one." : errText(error));
    closeSheet(); notify("ok", "Password changed", "Use it the next time you sign in.");
  });
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.photo) {
    const f = t.files[0]; t.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) return notify("err", "Choose a photo", "Use a JPG or PNG picture.");
    try {
      notify("info", "Saving your photo…");
      await saveProfile({ avatar: await shrinkPhoto(f) });
      render(); notify("ok", "Photo saved", "Your teachers will see it next to your name.");
    } catch (x) { notify("err", "Couldn't use that photo", /decode|bitmap|source/i.test(String(x)) ? "Try a JPG or PNG picture instead." : errText(x), 6000); }
    return;
  }
  if (t.dataset.up) {
    const user = St.user?.id;
    if (!user) return;
    const a = offlineAssignments(user).find((x) => x.id === t.dataset.up);
    if (!a || a.graded) return notify("err", "This assignment is unavailable");
    const files = [...t.files];
    t.value = "";
    if (!files.length) return;
    const big = files.find((f) => f.size > MAX_FILE_MB * 1048576);
    if (big) return notify("err", `${big.name} is too big`, `Each file can be up to ${MAX_FILE_MB} MB.`);
    const label = t.closest("label");
    label.innerHTML = '<span class="spin"></span> Saving work…';
    try {
      const batch = crypto.randomUUID();
      const form = new FormData();
      form.append("assignment", JSON.stringify({ ...a, batch }));
      for (const file of files) form.append("files", await shrinkUpload(file));
      if (!sameUser(user)) return;
      const store = async () => {
        const cache = await caches.open(workCache(user));
        await cache.put(queueKey(a.id), new Response(form, { headers: { "X-Guro-Batch": batch } }));
      };
      if (navigator.locks) await navigator.locks.request(workCache(user), store);
      else await store();
    } catch (error) {
      if (sameUser(user)) { notify("err", "Couldn't save your work", errText(error), 7000); render(); }
      return;
    }
    if (!sameUser(user)) return;
    notify("info", "Work saved on this device", navigator.onLine ? "Sending to your teacher." : "Waiting for internet.");
    render();
    void sendQueuedWork();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.target.id === "msgin" && e.key === "Enter") { e.preventDefault(); document.querySelector("[data-act=send]")?.click(); }
  if (e.target.id === "gmsgin" && e.key === "Enter") { e.preventDefault(); document.querySelector("[data-act=gsend]")?.click(); }
  if (e.key === "Escape") { closeSheet(); closeMenus(); if (St.reply || St.edit) { St.reply = null; St.edit = null; render(); } }
});

/* ---------- swipe a message to the right to reply ---------- */
const SW = { row: null, x0: 0, y0: 0, dx: 0, on: false };
document.addEventListener("pointerdown", (e) => {
  const row = e.target.closest(".mrow:not(.gone)");
  if (!row || e.target.closest("button,a") || (e.pointerType === "mouse" && e.button !== 0)) return;
  Object.assign(SW, { row, x0: e.clientX, y0: e.clientY, dx: 0, on: false });
});
document.addEventListener("pointermove", (e) => {
  if (!SW.row) return;
  const dx = e.clientX - SW.x0, dy = e.clientY - SW.y0;
  if (!SW.on) { if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { SW.row = null; return; } if (dx > 10 && dx > Math.abs(dy)) SW.on = true; else return; }
  getSelection()?.removeAllRanges();
  SW.dx = Math.max(0, Math.min(dx, 90));
  SW.row.style.transform = `translateX(${SW.dx}px)`;
  SW.row.classList.toggle("swiping", SW.dx > 55);
});
const endSwipe = () => {
  if (!SW.row) return;
  const row = SW.row, go = SW.on && SW.dx > 55;
  row.style.transition = "transform .2s"; row.style.transform = ""; row.classList.remove("swiping");
  setTimeout(() => (row.style.transition = ""), 220);
  SW.row = null;
  if (go) { const m = St.msgs.find((x) => x.id === row.dataset.mid); if (m) { navigator.vibrate?.(15); startReply(m); } }
};
document.addEventListener("pointerup", endSwipe);
document.addEventListener("pointercancel", endSwipe);

/* ---------- pull down to refresh ---------- */
// On a phone, pulling the page down from the top reloads your classes, grades, work and messages.
const PULL = { y0: null, d: 0, busy: false };
function pullEl() {
  let el = $("ptr");
  if (!el) { el = document.createElement("div"); el.id = "ptr"; el.className = "ptr"; el.innerHTML = `<span class="ptr-ic">${svg("refresh")}</span>`; document.body.appendChild(el); }
  return el;
}
addEventListener("touchstart", (e) => {
  if (!St.user || PULL.busy || scrollY > 0 || $("sheet") || e.touches.length !== 1) return;
  if (e.target.closest("input,textarea,.msgs")) return;
  PULL.y0 = e.touches[0].clientY; PULL.d = 0;
}, { passive: true });
addEventListener("touchmove", (e) => {
  if (PULL.y0 === null) return;
  PULL.d = Math.max(0, e.touches[0].clientY - PULL.y0);
  if (scrollY > 0) { PULL.y0 = null; PULL.d = 0; }
  const el = pullEl(), pull = Math.min(PULL.d * 0.5, 90);
  el.style.transform = `translate(-50%, ${pull - 50}px) rotate(${pull * 4}deg)`;
  el.style.opacity = Math.min(1, pull / 50);
  el.classList.toggle("ready", pull >= 60);
}, { passive: true });
addEventListener("touchend", async () => {
  if (PULL.y0 === null) return;
  const el = pullEl(), go = PULL.d * 0.5 >= 60;
  PULL.y0 = null; PULL.d = 0;
  if (!go) { el.style.transform = ""; el.style.opacity = 0; return; }
  PULL.busy = true; el.classList.add("spinning"); el.style.transform = "translate(-50%, 18px)";
  try { await loadAll(); render(); checkVersion(); notify("ok", "Up to date"); }
  catch (x) { notify("err", "Couldn't refresh", errText(x)); }
  finally { PULL.busy = false; el.classList.remove("spinning", "ready"); el.style.transform = ""; el.style.opacity = 0; }
});

/* ---------- new version of the site ---------- */
// When a newer version has been published, show a bar so the student can refresh to get it.
async function checkVersion() {
  try {
    const r = await fetch("/version.json?t=" + Date.now(), { cache: "no-store" });
    const { build } = await r.json();
    if (build && build !== __BUILD__ && !$("newver")) {
      const bar = document.createElement("div");
      bar.id = "newver"; bar.className = "newver";
      bar.innerHTML = `<span><b>E-Pandu has been updated.</b> Refresh to get the newest version.</span><button class="btn sm chalk" data-act="reload">Refresh</button>`;
      document.body.appendChild(bar);
    }
  } catch { /* offline: try again later */ }
}
setInterval(checkVersion, 5 * 60 * 1000);
addEventListener("focus", checkVersion);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });

(async function start() {
  const th = localStorage.getItem("guro-student-theme");
  if (th) document.documentElement.classList.add(th);
  const kind = LANDING.hash.get("type"), forTeacher = LANDING.q.get("for") === "teacher";
  const keepHash = /^#(classes|news|profile|offline|class\/|group\/)/.test(location.hash) ? location.hash : "";
  const { data } = await sb.auth.getSession();
  if (location.search || (location.hash && !keepHash)) history.replaceState(null, "", HERE + keepHash);
  route();
  St.user = data.session?.user || null;
  if (linkError()) { St.user = null; return render(); }
  if (kind === "recovery" && St.user) return newPasswordScreen(forTeacher);
  if (forTeacher && St.user) {
    // A teacher confirming their email: they use the desktop app, not this site.
    await sb.auth.signOut({ scope: "local" }); St.user = null;
    return messageScreen("Email confirmed", "Your E-Pandu teacher account is ready. Go back to <b>E-Pandu on your computer</b> and sign in. You can close this page.");
  }
  if ("serviceWorker" in navigator) { try { await registerWorker(); if (pushOK) await pushState(); } catch { /* browser features may be unavailable */ } }
  if (St.user && navigator.onLine) { try { await loadAll(); } catch (e) { notify("err", "Couldn't load your classes", errText(e), 7000); } }
  if (St.user && !navigator.onLine) { St.room = null; St.tab = "offline"; }
  render();
  if (St.user && navigator.onLine) await openInvite().then(render);
  void sendQueuedWork();
  if (kind === "signup" && St.user) notify("ok", "Email confirmed", "Your account is ready. Now join your class with its code.", 6000);
  if (St.user) { const soon = dueSoon().sort((a, b) => a.due - b.due); if (soon[0]) setTimeout(() => notify("info", `${soon[0].a.title} is due ${relDue(soon[0].due)}`, `${soon[0].c.code}${soon.length > 1 ? ` · and ${soon.length - 1} more due soon` : ""}`, 7000), 900); }
  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { St.user = null; render(); } if (ev === "PASSWORD_RECOVERY") newPasswordScreen(false); });
  // Refresh when the student comes back, at most once a minute. Live chat disconnects while E-Pandu is in the
  // background, so idle phones don't hold a connection open.
  const back = () => { if (!St.user || $("sheet")) return; if (!St.channel && St.classes.length) listen(St.classes.map((c) => c.id)); if (Date.now() - (St.loadedAt || 0) > 60000) loadAll().then(render).catch(() => {}); };
  addEventListener("focus", back);
  addEventListener("online", () => { void sendQueuedWork(); back(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return back();
    clearTimeout(St.idleT);
    St.idleT = setTimeout(() => { if (document.hidden && St.channel) { sb.removeChannel(St.channel); St.channel = null; } }, 30000);
  });
})();
