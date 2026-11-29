// The Guro student website: a portal of class cards. Each class opens a room with the student's own
// grades, work to hand in, and chat with the teacher. Also announcements from all classes and a profile.
import "@fontsource/lexend/400.css";
import "@fontsource/lexend/600.css";
import "@fontsource/lexend/700.css";
import "./web.css";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_KEY, MAX_FILE_MB } from "../src/shared/config.js";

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
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;

function notify(kind, title, msg = "", ms = 3800) {
  const n = document.createElement("div");
  n.className = "nt " + kind;
  n.innerHTML = `<div class="ni">${kind === "ok" ? "✓" : kind === "err" ? "!" : "i"}</div><div><b>${esc(title)}</b>${msg ? `<p>${esc(msg)}</p>` : ""}</div>`;
  $("toasts").appendChild(n);
  while ($("toasts").children.length > 3) $("toasts").firstChild.remove();
  setTimeout(() => n.remove(), ms);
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
const St = { user: null, tab: "classes", room: null, rtab: "grades", chat: "teacher", feed: "all", q: "", wq: "", wf: "all", photos: {}, roster: [], pending: [], classes: [], posts: [], asg: [], subs: [], grades: [], msgs: [], profile: null, channel: null };
const myRoster = (cid) => St.roster.find((r) => r.class_id === cid);
const clsOf = (id) => St.classes.find((c) => c.id === id);
const seenKey = (cid) => `guro-seen-${St.user.id}-${cid}`;
const unreadOf = (cid) => {
  const seen = +(localStorage.getItem(seenKey(cid)) || 0), r = myRoster(cid);
  return St.msgs.filter((m) => m.class_id === cid && m.sender !== St.user.id && (!m.roster_id || m.roster_id === r?.id) && new Date(m.created_at).getTime() > seen).length;
};
const dueList = () => St.asg.filter((a) => !a.deleted && !St.subs.some((s) => s.assignment_id === a.id) && (!a.due_at || new Date(a.due_at) > new Date(Date.now() - 3 * 86400000)));
const PERIOD_ORDER = ["Prelim", "Midterm", "Semi-final", "Finals"];
const periodIdx = (t) => { const i = PERIOD_ORDER.indexOf(t); return i < 0 ? 9 : i; };
const latestGrade = (cid) => { const r = myRoster(cid), gs = St.grades.filter((g) => g.roster_id === r?.id).sort((a, b) => periodIdx(b.term) - periodIdx(a.term)); return gs.find((g) => g.data?.final) || gs[0]; };
const myName = () => St.profile?.display_name || St.roster[0]?.name || (St.user?.email || "").split("@")[0];
const initials = (n) => (n || "?").replace(/^(prof\.?|professor|dr\.?|engr\.?|ma'?am|sir|mr\.?|ms\.?|mrs\.?|ustadh|ustadha)\s+/i, "").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
const avatar = (src, name, size = "") => `<span class="avatar ${size}">${src ? `<img src="${esc(src)}" alt="">` : esc(initials(name))}</span>`;

async function loadAll() {
  const uid = St.user.id;
  const [ro, pend, prof] = await Promise.all([
    sb.from("roster").select("*").eq("student_user", uid).eq("removed", false),
    sb.rpc("my_pending"),
    sb.from("profiles").select("*").eq("id", uid).maybeSingle(),
  ]);
  if (ro.error) throw ro.error;
  // Classes the teacher hasn't approved yet show as "waiting" with no content.
  St.pending = pend.data || [];
  St.profile = prof.data || null;
  St.roster = (ro.data || []).filter((r) => r.approved);
  const ids = St.roster.map((r) => r.class_id);
  if (!ids.length) { Object.assign(St, { classes: [], posts: [], asg: [], subs: [], grades: [], msgs: [] }); return; }
  const [c, p, a, s, g, m] = await Promise.all([
    sb.from("classes").select("*").in("id", ids).eq("archived", false),
    sb.from("posts").select("*").in("class_id", ids).order("created_at", { ascending: false }).limit(100),
    sb.from("assignments").select("*").in("class_id", ids).order("due_at", { ascending: true, nullsFirst: false }),
    sb.from("submissions").select("*").in("roster_id", St.roster.map((r) => r.id)),
    sb.from("grades").select("*").in("roster_id", St.roster.map((r) => r.id)),
    sb.from("messages").select("*").in("class_id", ids).order("created_at").limit(1000),
  ]);
  for (const r of [c, p, a, s, g, m]) if (r.error) throw r.error;
  St.photos = {};
  Object.assign(St, { classes: c.data, posts: p.data.filter((x) => !x.deleted), asg: a.data, subs: s.data, grades: g.data, msgs: m.data });
  listen(ids);
}

function listen(ids) {
  if (St.channel) sb.removeChannel(St.channel);
  St.channel = sb.channel("guro-msgs");
  for (const id of ids) St.channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `class_id=eq.${id}` }, ({ new: m }) => {
    if (St.msgs.some((x) => x.id === m.id)) return;
    St.msgs.push(m);
    if (m.sender === St.user.id) return;
    const here = St.room === m.class_id && St.rtab === "chat";
    render();
    if (!here && m.from_teacher) notify("info", `New message from ${clsOf(m.class_id)?.teacher_name || "your teacher"}`, m.body.slice(0, 80));
  });
  St.channel.subscribe();
}

/* ---------- screens ---------- */
function classes() {
  const due = dueList(), unread = St.classes.reduce((n, c) => n + unreadOf(c.id), 0);
  const first = myName().split(" ")[0];
  const nothing = !St.classes.length && !St.pending.length;
  return `<section class="welcome"><div><div class="hi">Hi, ${esc(first)}!</div><h1>${nothing ? "Let's join your first class" : `You have ${St.classes.length} class${St.classes.length === 1 ? "" : "es"}`}</h1>
    <p>${nothing ? "Ask your teacher for the class code, then enter it with your student number." : due.length ? `Next to hand in: <b>${esc(due[0].title)}</b>${due[0].due_at ? `, due ${fmt(due[0].due_at, { weekday: "short", month: "short", day: "numeric" })}` : ""}` : "You're all caught up. Nice work!"}</p></div>
    ${nothing ? "" : `<div class="stats"><a href="#classes" class="stat"><b>${due.length}</b><span>to hand in</span></a><a href="#news" class="stat"><b>${St.posts.length}</b><span>new posts</span></a><span class="stat ${unread ? "hot" : ""}"><b>${unread}</b><span>new messages</span></span></div>`}</section>
  ${nothing ? joinCard() : `<div class="sechead"><h2>My classes</h2><button class="btn sm" data-act="refresh">${svg("refresh")}Refresh</button></div>
  ${St.classes.length + St.pending.length > 1 ? searchBox("csearch", St.q, "Search classes or teachers") : ""}
  <div class="cgrid">${St.classes.map(classCard).join("")}${St.pending.map(pendingCard).join("")}<button class="ccard add" data-act="joinform"><span class="plus">+</span><b>Join a class</b><span class="small mute">Use the code from your teacher</span></button></div><p class="card empty nomatch" id="cnone" hidden>No class matches your search.</p>`}`;
}
function classCard(c) {
  const g = latestGrade(c.id), d = g?.data, fail = d && d.pct !== null && d.pct < d.pass;
  const todo = dueList().filter((a) => a.class_id === c.id).length, un = unreadOf(c.id);
  return `<a class="ccard" href="#class/${c.id}/grades" data-s="${esc([c.code, c.title, c.section, c.teacher_name].join(" ").toLowerCase())}" style="--c:${esc(c.color || "#24574b")}">
    <div class="cban"><div><span class="ccode">${esc(c.code)}</span><span class="csec">${esc(c.section)}</span></div>${un ? `<em class="badge">${un}</em>` : ""}</div>
    <div class="cbody"><h3>${esc(c.title)}</h3><div class="teacher">${avatar("", c.teacher_name, "xs")}<span>${esc(c.teacher_name || "Your teacher")}</span></div>
    ${c.schedule || c.room ? `<div class="meta">${svg("clock")}<span>${[c.schedule, c.room].filter(Boolean).map(esc).join(" · ")}</span></div>` : ""}</div>
    <div class="cfoot"><span class="pill ${d ? (fail ? "bad" : "ok") : ""}">${d ? `${svg("grades")}${esc(d.final?.grade || d.grade)} · ${esc(d.final ? "Final" : g.term)}` : "No grade yet"}</span>${todo ? `<span class="pill warn">${svg("work")}${todo} to do</span>` : ""}${un ? `<span class="pill blue">${svg("chat")}${un} new</span>` : ""}</div></a>`;
}
function pendingCard(p) {
  return `<div class="ccard wait" data-s="${esc([p.code, p.title, p.section, p.teacher_name].join(" ").toLowerCase())}"><div class="cban"><div><span class="ccode">${esc(p.code)}</span><span class="csec">${esc(p.section)}</span></div><span class="pill warn">Waiting</span></div>
    <div class="cbody"><h3>${esc(p.title)}</h3><p class="small mute">${esc(p.teacher_name || "Your teacher")} needs to approve you first. Student no. ${esc(p.student_no)}.</p></div>
    <div class="cfoot"><button class="btn sm" data-act="refresh">Check again</button></div></div>`;
}
function joinCard() {
  return `<div class="card joincard"><h2>Join a class</h2><p class="small mute">Use your student number exactly as the school gave it.</p>${joinFields()}</div>`;
}
const joinFields = () => `<div class="form"><label>Class code<input id="j_code" placeholder="e.g. 7KQ-24M" autocapitalize="characters" autocomplete="off"></label><label>Your student number<input id="j_no" placeholder="e.g. 2026-00123" autocomplete="off"></label><button class="btn pri wide" data-act="join">Join class</button></div>`;

function news() {
  const list = St.posts.filter((p) => St.feed === "all" || p.class_id === St.feed);
  return `<div class="sechead"><h2>Announcements</h2></div>
  ${St.classes.length > 1 ? `<div class="chips"><button data-feed="all" class="${St.feed === "all" ? "on" : ""}">All classes</button>${St.classes.map((c) => `<button data-feed="${c.id}" class="${St.feed === c.id ? "on" : ""}" style="--c:${esc(c.color)}">${esc(c.code)}</button>`).join("")}</div>` : ""}
  ${list.map((p) => { const c = clsOf(p.class_id) || {}; return `<article class="card post" style="--c:${esc(c.color || "#24574b")}">
    <div class="phead">${avatar("", c.teacher_name, "sm")}<div><b>${esc(c.teacher_name || "Your teacher")}</b><div class="small mute"><a class="ctag" href="#class/${c.id}/materials">${esc(c.code)}</a> · ${fmt(p.created_at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div></div></div>
    <h3>${esc(p.title)}</h3>${p.body ? `<p class="pbody">${esc(p.body)}</p>` : ""}
    ${(p.files || []).length ? `<div class="files">${p.files.map((f) => `<button class="att" data-mat="${esc(f.path)}">${svg("file")}<span>${esc(f.name)}</span></button>`).join("")}</div>` : ""}</article>`; }).join("") || `<div class="card empty">${St.classes.length ? "No announcements yet. Your teachers' posts show up here." : "Join a class to see announcements from your teacher."}</div>`}`;
}

function profile() {
  const p = St.profile || {}, name = myName(), dark = document.documentElement.classList.contains("dark");
  return `<section class="card pcard"><div class="pav">${avatar(p.avatar, name, "xl")}<label class="camera" aria-label="Change photo">${svg("camera")}<input type="file" accept="image/*" data-photo="1"></label></div>
    <h2>${esc(name)}</h2><div class="small mute">${esc(St.user.email)}</div>
    <div class="row center"><label class="btn sm">${svg("camera")}${p.avatar ? "Change photo" : "Add a photo"}<input type="file" accept="image/*" data-photo="1" hidden></label>${p.avatar ? '<button class="btn sm" data-act="rmphoto">Remove</button>' : ""}</div>
    <p class="small mute">Your teachers and classmates see your photo, so they know it's really you.</p></section>
  <section class="card"><h3>Your name</h3><p class="small mute">How your name shows on Guro.</p><div class="row nowrap"><input id="pname" value="${esc(p.display_name || "")}" placeholder="${esc(St.roster[0]?.name || "Your full name")}" maxlength="120"><button class="btn pri" data-act="savename">Save</button></div></section>
  <section class="card"><h3>Your classes</h3>${St.classes.length || St.pending.length ? `<div class="mini">${St.classes.map((c) => `<a href="#class/${c.id}/grades" style="--c:${esc(c.color)}"><b>${esc(c.code)}</b><span>${esc(c.title)}</span><small>No. ${esc(myRoster(c.id)?.student_no || "")}</small></a>`).join("")}${St.pending.map((x) => `<div style="--c:var(--chalk)"><b>${esc(x.code)}</b><span>${esc(x.title)}</span><small>Waiting for approval</small></div>`).join("")}</div>` : '<p class="small mute">You haven\'t joined a class yet.</p>'}
    <button class="btn sm" data-act="joinform" style="margin-top:12px">+ Join a class</button></section>
  <section class="card"><h3>Settings</h3>
    <div class="setrow"><span>Dark mode</span><button class="switch ${dark ? "on" : ""}" data-act="theme" role="switch" aria-checked="${dark}" aria-label="Dark mode"><i></i></button></div>
    <div class="setrow"><span>Password</span><button class="btn sm" data-act="pwform">Change</button></div>
    <div class="setrow"><span>Guro shows only your own grades and work.</span></div></section>
  <button class="btn wide out" data-act="signout">Sign out</button>`;
}

/* ---------- a class's room ---------- */
function room() {
  const c = clsOf(St.room);
  if (!c) return `<a class="back" href="#classes">${svg("back")}All classes</a><div class="card empty">This class isn't available. Your teacher may not have approved you yet.</div>`;
  const un = unreadOf(c.id), todo = dueList().filter((a) => a.class_id === c.id).length;
  const tabs = [["grades", "Grades", 0], ["work", "Work", todo], ["materials", "Materials", 0], ["chat", "Chat", St.rtab === "chat" ? 0 : un]];
  return `<a class="back" href="#classes">${svg("back")}All classes</a>
  <section class="rhead" style="--c:${esc(c.color || "#24574b")}"><div class="ccode">${esc(c.code)} · ${esc(c.section)}</div><h1>${esc(c.title)}</h1>
    <div class="rmeta"><span class="teacher">${avatar("", c.teacher_name, "xs")}${esc(c.teacher_name || "Your teacher")}</span>${c.schedule || c.room ? `<span class="meta">${svg("clock")}${[c.schedule, c.room].filter(Boolean).map(esc).join(" · ")}</span>` : ""}</div></section>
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
  return head + list.map((a) => { const s = St.subs.find((x) => x.assignment_id === a.id && x.roster_id === r?.id); const late = a.due_at && new Date() > new Date(a.due_at); return `<div class="card wcard" data-s="${esc([a.title, a.instructions, a.term, ...(a.files || []).map((f) => f.name)].join(" ").toLowerCase())}"><div class="row between nowrap"><b>${esc(a.title)}</b>${s ? (s.score !== null ? `<span class="tag ok">${s.score}/${a.max_score}</span>` : '<span class="tag ok">Handed in</span>') : late ? '<span class="tag bad">Past due</span>' : '<span class="tag warn">To do</span>'}</div><div class="small mute" style="margin-top:4px">${a.term ? `<span class="pill">${esc(a.term)}</span> ` : ""}${a.due_at ? "Due " + fmt(a.due_at) + " · " : ""}${a.max_score} points</div>${a.instructions ? `<p class="small" style="margin-top:8px;white-space:pre-wrap">${esc(a.instructions)}</p>` : ""}${(a.files || []).length ? `<div class="asgfiles"><div class="small mute">From your teacher</div><div class="files">${a.files.map((f) => `<button class="att" data-mat="${esc(f.path)}">${svg("file")}<span>${esc(f.name)}</span></button>`).join("")}</div></div>` : ""}
    ${s ? `<div class="files">${(s.files || []).map((f) => `<button class="att" data-work="${esc(f.path)}">${svg("file")}<span>${esc(f.name)}</span></button>`).join("")}</div>${s.feedback ? `<p class="small fb"><b>${esc(c.teacher_name || "Teacher")}:</b> ${esc(s.feedback)}</p>` : ""}${s.score === null ? `<label class="drop" style="margin-top:10px"><input type="file" data-up="${a.id}" multiple>Replace your work<span class="small">Up to ${MAX_FILE_MB} MB per file</span></label>` : ""}`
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
  return (files.length ? `${files.length > 4 ? searchBox("msearch", "", "Search files in " + c.code) : ""}<div class="card"><h3>Files</h3><div class="flist">${files.map((f) => `<button class="frow mfile" data-mat="${esc(f.path)}" data-s="${esc((f.name + " " + f.from).toLowerCase())}"><span class="ft" style="background:${col(ext(f.name))}">${esc(ext(f.name).toUpperCase().slice(0, 4) || "FILE")}</span><span class="fn"><b>${esc(f.name)}</b><small>${esc(f.from)} · ${fmt(f.when, { month: "short", day: "numeric" })}</small></span>${svg("file")}</button>`).join("")}</div><p class="small mute nomatch" id="mnone" hidden>No file matches your search.</p></div>` : "")
    + (posts.length ? `<h3 class="subhead">Announcements</h3>` : "") + posts.map((p) => `<article class="card post" style="--c:${esc(c.color || "#24574b")}"><div class="small mute">${fmt(p.created_at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div><h3>${esc(p.title)}</h3>${p.body ? `<p class="pbody">${esc(p.body)}</p>` : ""}${(p.files || []).length ? `<div class="files">${p.files.map((f) => `<button class="att" data-mat="${esc(f.path)}">${svg("file")}<span>${esc(f.name)}</span></button>`).join("")}</div>` : ""}</article>`).join("");
}
function roomChat(c) {
  const r = myRoster(c.id);
  if (!St.photos[c.id]) { St.photos[c.id] = {}; sb.rpc("class_photos", { p_class: c.id }).then(({ data }) => { if (data?.length) { St.photos[c.id] = Object.fromEntries(data.map((x) => [x.user_id, x.avatar])); if (St.room === c.id && St.rtab === "chat") render(); } }); }
  const list = St.msgs.filter((m) => m.class_id === c.id && (St.chat === "teacher" ? m.roster_id === r.id : !m.roster_id));
  return `<div class="seg"><button data-chat="teacher" class="${St.chat === "teacher" ? "on" : ""}">${esc(c.teacher_name || "Teacher")}</button><button data-chat="class" class="${St.chat === "class" ? "on" : ""}">Class chat</button></div>
  ${St.chat === "class" && c.chat_locked ? '<p class="small mute">Only your teacher can post here.</p>' : ""}
  <div class="msgs" id="msgs">${list.map((m) => { const me = m.sender === St.user.id, who = m.from_teacher ? c.teacher_name || "Teacher" : me ? myName() : m.sender_name; const pic = me ? St.profile?.avatar : m.from_teacher ? "" : (St.photos[c.id] || {})[m.sender]; return `<div class="mrow ${me ? "me" : ""}">${avatar(pic, who, "sm")}<div class="bub ${me ? "me" : ""}">${!me && St.chat === "class" ? `<div class="who">${esc(who)}</div>` : ""}${esc(m.body)}<small>${fmt(m.created_at)}</small></div></div>`; }).join("") || `<p class="empty">${St.chat === "teacher" ? "Send your teacher a message. Only you and your teacher can see it." : "No messages in the class chat yet."}</p>`}</div>
  ${St.chat === "class" && c.chat_locked ? "" : `<div class="composer"><div><input id="msgin" placeholder="${St.chat === "teacher" ? "Message your teacher" : "Message the class"}" autocomplete="off"><button class="btn pri" data-act="send">Send</button></div></div>`}`;
}

/* ---------- frame ---------- */
function paintTabs() {
  const un = St.classes.reduce((n, c) => n + unreadOf(c.id), 0);
  const tb = [["classes", "Classes", un], ["news", "Announcements", 0], ["profile", "Profile", 0]];
  $("tabs").innerHTML = `<div>${tb.map(([k, l, n]) => `<a href="#${k}" class="${St.tab === k ? "on" : ""}">${k === "profile" ? avatar(St.profile?.avatar, myName(), "tab") : svg(k)}${l}${n ? `<em>${n}</em>` : ""}</a>`).join("")}</div>`;
}
function render() {
  if (!St.user) return authScreen();
  const body = St.room ? room() : { classes, news, profile }[St.tab]();
  $("app").innerHTML = `<div class="shell"><header class="bar"><a class="brand" href="#classes"><div class="mark">${MARK}</div><b>Guro</b></a><a class="mylink" href="#profile" aria-label="Your profile"><span class="small mute">${esc(myName().split(" ")[0])}</span>${avatar(St.profile?.avatar, myName(), "sm")}</a></header>
    <main class="content ${St.room ? "inroom" : ""} ${St.room && St.rtab === "chat" ? "chatting" : ""}" id="content">${body}</main></div><nav class="tabbar" id="tabs"></nav>`;
  paintTabs();
  applySearch();
  if (St.room && St.rtab === "chat") { localStorage.setItem(seenKey(St.room), String(Date.now())); paintTabs(); scrollTo(0, document.body.scrollHeight); }
}
function route() {
  const h = location.hash.slice(1).split("/");
  if (h[0] === "class" && h[1]) { if (St.room !== h[1]) { St.wq = ""; St.wf = "all"; } St.tab = "classes"; St.room = h[1]; St.rtab = ["grades", "work", "materials", "chat"].includes(h[2]) ? h[2] : "grades"; }
  else { St.room = null; St.tab = ["classes", "news", "profile"].includes(h[0]) ? h[0] : "classes"; }
}
addEventListener("hashchange", () => { route(); if (St.user) { render(); if (!(St.room && St.rtab === "chat")) scrollTo(0, 0); } });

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
async function saveProfile(patch) {
  const { data, error } = await sb.from("profiles").upsert({ id: St.user.id, display_name: St.profile?.display_name || "", avatar: St.profile?.avatar || "", ...patch, updated_at: new Date().toISOString() }).select().single();
  if (error) throw error;
  St.profile = data;
}

/* ---------- sign in ---------- */
let mode = "up";
function authScreen() {
  $("app").innerHTML = `<div class="auth"><div class="board"><div class="mark">${MARK}</div><h1>Guro for students</h1><p>See announcements from your teachers, your own grades and attendance, hand in work and message your teacher.</p></div>
  <div class="seg"><button data-mode="up" class="${mode === "up" ? "on" : ""}">Create account</button><button data-mode="in" class="${mode === "in" ? "on" : ""}">Sign in</button></div>
  <form id="authform" novalidate><label>Email<input id="a_email" type="email" autocomplete="email" autocapitalize="off"></label><label>Password<input id="a_pw" type="password" autocomplete="${mode === "up" ? "new-password" : "current-password"}" placeholder="${mode === "up" ? "At least 8 characters" : ""}"></label><div class="err" id="aerr" hidden></div><button class="btn pri wide" id="abtn" type="submit">${mode === "up" ? "Create account" : "Sign in"}</button>${mode === "in" ? '<button class="btn wide" type="button" data-act="forgot">Forgot your password?</button>' : ""}</form>
  <p class="small mute" style="text-align:center">After signing in, you join each class with its code and your student number.</p></div>`;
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
      notify("ok", "Password changed", forTeacher ? "Sign in to Guro on your computer with it." : "You're signed in.");
      if (forTeacher) { await sb.auth.signOut({ scope: "local" }); return messageScreen("Password changed", "Go back to <b>Guro on your computer</b> and sign in with your new password. You can close this page."); }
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
  const t = e.target.closest("[data-act],[data-mode],[data-chat],[data-mat],[data-work],[data-feed],[data-wf]");
  if (!t) return;
  const d = t.dataset;
  if (d.mode) { mode = d.mode; return authScreen(); }
  if (d.act === "tosignin") { mode = "in"; return authScreen(); }
  if (d.act === "resend") return resend(d.email, t);
  if (d.chat) { St.chat = d.chat; return render(); }
  if (d.feed) { St.feed = d.feed; return render(); }
  if (d.wf) { St.wf = d.wf; return render(); }
  if (d.mat || d.work) return busy(t, "Opening", async () => { const { data, error } = await sb.storage.from(d.mat ? "materials" : "work").createSignedUrl(d.mat || d.work, 600); if (error) throw error; window.open(data.signedUrl, "_blank", "noopener"); });
  switch (d.act) {
    case "joinform": return openSheet(`<h2>Join a class</h2><p class="small mute">Ask your teacher for the class code. Use your student number exactly as the school gave it. Your teacher approves you before the class opens.</p>${joinFields()}`);
    case "closesheet": return closeSheet();
    case "reload": return location.reload();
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
      return busy(t, "", async () => { const { data, error } = await sb.from("messages").insert({ class_id: c.id, roster_id: St.chat === "teacher" ? r.id : null, body }).select().single(); if (error) throw error; if (!St.msgs.some((x) => x.id === data.id)) St.msgs.push(data); render(); $("msgin")?.focus(); });
    }
    case "savename": {
      const n = $("pname").value.trim().replace(/\s+/g, " ");
      return busy(t, "Saving", async () => { await saveProfile({ display_name: n }); render(); notify("ok", "Name saved", n || "Using the name on your class list."); });
    }
    case "rmphoto": return busy(t, "Removing", async () => { await saveProfile({ avatar: "" }); render(); notify("ok", "Photo removed"); });
    case "pwform": return openSheet(`<h2>Change your password</h2><p class="small mute">Use at least 8 characters.</p><form id="pwchange" class="form" novalidate><label>New password<input id="np1" type="password" autocomplete="new-password"></label><label>Type it again<input id="np2" type="password" autocomplete="new-password"></label><div class="err" id="nperr" hidden></div><button class="btn pri wide" id="npbtn" type="submit">Save new password</button></form>`);
    case "theme": { const dk = !document.documentElement.classList.contains("dark"); document.documentElement.classList.toggle("dark", dk); document.documentElement.classList.toggle("light", !dk); localStorage.setItem("guro-student-theme", dk ? "dark" : "light"); return render(); }
    case "refresh": return busy(t, "Refreshing", async () => { await loadAll(); render(); notify("ok", "Up to date"); });
    case "signout": await sb.auth.signOut(); St.user = null; location.hash = ""; return render();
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
    const a = St.asg.find((x) => x.id === t.dataset.up), r = myRoster(a.class_id);
    const files = [...t.files];
    const big = files.find((f) => f.size > MAX_FILE_MB * 1048576);
    if (big) { t.value = ""; return notify("err", `${big.name} is too big`, `Each file can be up to ${MAX_FILE_MB} MB.`); }
    const label = t.closest("label");
    label.innerHTML = `<span class="spin"></span> Uploading ${files.length} file${files.length > 1 ? "s" : ""}…`;
    try {
      const up = [];
      for (const f of files) {
        const path = `${a.class_id}/${a.id}/${r.id}/${Date.now()}-${f.name.replace(/[^\w.\- ()]+/g, "_")}`;
        const { error } = await sb.storage.from("work").upload(path, f, { upsert: false });
        if (error) throw error;
        up.push({ name: f.name, size: f.size, path });
      }
      const { error } = await sb.from("submissions").upsert({ assignment_id: a.id, roster_id: r.id, class_id: a.class_id, files: up }, { onConflict: "assignment_id,roster_id" });
      if (error) throw error;
      await loadAll(); render();
      notify("ok", "Work handed in", `${a.title}. Your teacher will check it.`);
    } catch (x) { notify("err", "Upload didn't finish", errText(x), 7000); render(); }
  }
});
document.addEventListener("keydown", (e) => {
  if (e.target.id === "msgin" && e.key === "Enter") { e.preventDefault(); document.querySelector("[data-act=send]")?.click(); }
  if (e.key === "Escape") closeSheet();
});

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
      bar.innerHTML = `<span><b>Guro has been updated.</b> Refresh to get the newest version.</span><button class="btn sm chalk" data-act="reload">Refresh</button>`;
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
  const keepHash = /^#(classes|news|profile|class\/)/.test(location.hash) ? location.hash : "";
  const { data } = await sb.auth.getSession();
  if (location.search || (location.hash && !keepHash)) history.replaceState(null, "", HERE + keepHash);
  route();
  St.user = data.session?.user || null;
  if (linkError()) { St.user = null; return render(); }
  if (kind === "recovery" && St.user) return newPasswordScreen(forTeacher);
  if (forTeacher && St.user) {
    // A teacher confirming their email: they use the desktop app, not this site.
    await sb.auth.signOut({ scope: "local" }); St.user = null;
    return messageScreen("Email confirmed", "Your Guro teacher account is ready. Go back to <b>Guro on your computer</b> and sign in. You can close this page.");
  }
  if (St.user) { try { await loadAll(); } catch (e) { notify("err", "Couldn't load your classes", errText(e), 7000); } }
  render();
  if (kind === "signup" && St.user) notify("ok", "Email confirmed", "Your account is ready. Now join your class with its code.", 6000);
  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { St.user = null; render(); } if (ev === "PASSWORD_RECOVERY") newPasswordScreen(false); });
  addEventListener("focus", () => { if (St.user && !$("sheet")) loadAll().then(render).catch(() => {}); });
})();
