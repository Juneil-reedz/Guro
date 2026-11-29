// The Guro student website: join classes, read announcements, see your own published grades,
// hand in work, and chat with your teacher.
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
const IC = { home: '<path d="M3 11 12 4l9 7v9H3z"/><path d="M9 20v-6h6v6"/>', grades: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', work: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 13h6M9 17h4"/>', chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/>' };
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
const St = { user: null, tab: "home", cls: null, view: "all", chat: "teacher", roster: [], pending: [], classes: [], posts: [], asg: [], subs: [], grades: [], msgs: [], unread: 0, channel: null };
const myRoster = (cid) => St.roster.find((r) => r.class_id === cid);
const clsOf = (id) => St.classes.find((c) => c.id === id);

async function loadAll() {
  const uid = St.user.id;
  const { data: roster, error } = await sb.from("roster").select("*").eq("student_user", uid).eq("removed", false);
  if (error) throw error;
  // Classes the teacher hasn't approved yet show as "waiting" with no content.
  const { data: pend } = await sb.rpc("my_pending");
  St.pending = pend || [];
  St.roster = (roster || []).filter((r) => r.approved);
  const ids = St.roster.map((r) => r.class_id);
  if (!ids.length) { Object.assign(St, { classes: [], posts: [], asg: [], subs: [], grades: [], msgs: [] }); return; }
  const [c, p, a, s, g, m] = await Promise.all([
    sb.from("classes").select("*").in("id", ids).eq("archived", false),
    sb.from("posts").select("*").in("class_id", ids).order("created_at", { ascending: false }).limit(60),
    sb.from("assignments").select("*").in("class_id", ids).order("due_at", { ascending: true, nullsFirst: false }),
    sb.from("submissions").select("*").in("roster_id", St.roster.map((r) => r.id)),
    sb.from("grades").select("*").in("roster_id", St.roster.map((r) => r.id)),
    sb.from("messages").select("*").in("class_id", ids).order("created_at").limit(800),
  ]);
  for (const r of [c, p, a, s, g, m]) if (r.error) throw r.error;
  Object.assign(St, { classes: c.data, posts: p.data, asg: a.data, subs: s.data, grades: g.data, msgs: m.data });
  if (!clsOf(St.cls)) St.cls = St.classes[0]?.id || null;
  const seen = +(localStorage.getItem("guro-seen-" + uid) || 0);
  St.unread = St.msgs.filter((x) => x.from_teacher && new Date(x.created_at).getTime() > seen).length;
  listen(ids);
}

function listen(ids) {
  if (St.channel) sb.removeChannel(St.channel);
  St.channel = sb.channel("guro-msgs");
  for (const id of ids) St.channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `class_id=eq.${id}` }, ({ new: m }) => {
    if (St.msgs.some((x) => x.id === m.id)) return;
    St.msgs.push(m);
    if (m.sender !== St.user.id) {
      if (St.tab === "chat") render(); else { St.unread++; paintTabs(); }
      if (m.from_teacher && St.tab !== "chat") notify("info", `New message from ${clsOf(m.class_id)?.teacher_name || "your teacher"}`, m.body.slice(0, 80));
    }
  });
  St.channel.subscribe();
}

/* ---------- screens ---------- */
function home() {
  const me = St.roster[0];
  const due = St.asg.filter((a) => !a.deleted && !St.subs.some((s) => s.assignment_id === a.id) && (!a.due_at || new Date(a.due_at) > new Date(Date.now() - 3 * 86400000)));
  if (!St.classes.length) return waiting() + joinCard(!St.pending.length);
  return `<div class="hero"><div class="hi">Hi, ${esc((me?.name || "").split(" ")[0] || "there")}!</div><h1>${due.length ? `${due.length} thing${due.length > 1 ? "s" : ""} to hand in` : "You're all caught up"}</h1>${due[0] ? `<p>${esc(due[0].title)}${due[0].due_at ? " · due " + fmt(due[0].due_at) : ""}</p>` : "<p>New announcements from your teachers show up here.</p>"}</div>
  ${St.classes.map((c) => { const ps = St.posts.filter((p) => p.class_id === c.id && !p.deleted); return `<div class="card clscard" style="--c:${esc(c.color)}"><div class="code">${esc(c.code)} · ${esc(c.section)}</div><h3>${esc(c.title)}</h3><div class="small mute">${esc(c.teacher_name || "")}${c.schedule ? " · " + esc(c.schedule) : ""}${c.room ? " · " + esc(c.room) : ""}</div>
    ${ps.slice(0, 3).map((p) => `<div class="post"><div class="row between"><b>${esc(p.title)}</b><span class="small mute">${fmt(p.created_at, { month: "short", day: "numeric" })}</span></div>${p.body ? `<p class="small" style="margin-top:4px;white-space:pre-wrap">${esc(p.body)}</p>` : ""}${(p.files || []).map((f) => `<button class="att" data-mat="${esc(f.path)}">📄 ${esc(f.name)}</button>`).join("")}</div>`).join("") || '<p class="small mute post">No announcements yet.</p>'}</div>`; }).join("")}
  ${waiting()}${joinCard(false)}`;
}
function waiting() {
  return (St.pending || []).map((p) => `<div class="card waitcard"><div class="code">${esc(p.code)} · ${esc(p.section)}</div><h3>${esc(p.title)}</h3><p class="small">${p.teacher_name ? esc(p.teacher_name) : "Your teacher"} needs to approve you first. You'll see announcements, grades and work here as soon as they do.</p><div class="row between" style="margin-top:10px"><span class="small mute">Student no. ${esc(p.student_no)}</span><button class="btn sm" data-act="refresh">Check again</button></div></div>`).join("");
}
function joinCard(first) {
  return `<div class="card ${first ? "" : "tint"}"><h2>${first ? "Join your first class" : "Join another class"}</h2><p class="small mute" style="margin-top:4px">Ask your teacher for the class code. Use your student number exactly as the school gave it.</p>
   <div style="display:grid;gap:10px;margin-top:12px"><input id="j_code" placeholder="Class code, e.g. 7KQ-24M" autocapitalize="characters"><input id="j_no" placeholder="Your student number"><button class="btn pri" data-act="join">Join class</button></div></div>`;
}
// A row of class chips (code and teacher) to switch between classes; "All" where an overview makes sense.
const teacherShort = (n) => (n || "").replace(/^(prof\.?|professor|dr\.?|engr\.?|ma'?am|sir|mr\.?|ms\.?|mrs\.?|ustadh|ustadha)\s+/i, "").split(" ").slice(-1)[0];
function picker(withAll) {
  if (St.classes.length < 2) return "";
  const cur = withAll ? St.view : St.cls;
  return `<div class="chips">${withAll ? `<button data-pick="all" class="${cur === "all" ? "on" : ""}"><b>All classes</b><span>${St.classes.length} classes</span></button>` : ""}${St.classes.map((c) => `<button data-pick="${c.id}" class="${cur === c.id ? "on" : ""}" style="--c:${esc(c.color)}"><b>${esc(c.code)}</b><span>${esc(teacherShort(c.teacher_name) || c.section)}</span></button>`).join("")}</div>`;
}
function gradeOverview() {
  return `<div class="card"><h2>Your grades</h2><p class="small mute" style="margin-top:2px">Latest grade each teacher has published. Tap a class for the details.</p><div style="margin-top:10px">${St.classes.map((c) => {
    const r = myRoster(c.id), gs = St.grades.filter((g) => g.roster_id === r?.id), last = gs.find((g) => g.term === "Finals") || gs[0], d = last?.data;
    const fail = d && d.pct !== null && d.pct < d.pass;
    return `<button class="grow-row" data-pick="${c.id}" style="--c:${esc(c.color)}"><div><b>${esc(c.code)}</b> <span class="mute">${esc(c.title)}</span><div class="small mute">${esc(c.teacher_name || "")}</div></div><div class="gr ${fail ? "bad" : ""}">${d ? `${esc(d.final?.grade || d.grade)}<small>${esc(d.final ? "Final" : last.term)}</small>` : '<small>Not published</small>'}</div></button>`;
  }).join("")}</div></div>`;
}
function grades() {
  if (!St.classes.length) return joinCard(true);
  if (St.classes.length > 1 && St.view === "all") return picker(true) + gradeOverview();
  const c = clsOf(St.cls);
  if (!c) return joinCard(true);
  const r = myRoster(c.id);
  const gs = St.grades.filter((g) => g.roster_id === r.id).sort((a, b) => (a.term === "Finals") - (b.term === "Finals"));
  const att = gs[gs.length - 1]?.data?.attendance;
  return picker(St.classes.length > 1) + (gs.length ? gs.map((g) => { const d = g.data; const fail = d.pct !== null && d.pct < d.pass; return `<div class="card" style="text-align:center"><div class="small mute">${esc(c.code)} · ${esc(g.term)} grade</div><div class="big" style="margin:8px 0;color:${fail ? "var(--red)" : "var(--pri)"}">${esc(d.grade)}</div><div class="small mute">${d.pct === null ? "" : d.pct.toFixed(1) + "% · "}published ${fmt(g.published_at, { month: "short", day: "numeric" })}</div>${d.final ? `<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)"><div class="small mute">Final grade</div><div class="big" style="font-size:34px;margin-top:4px">${esc(d.final.grade)}</div></div>` : ""}</div>
    ${d.comps.map((cp) => `<div class="card"><div class="row between"><b>${esc(cp.name)}</b><span class="small mute">${cp.w}% of the grade</span></div><div class="row" style="margin-top:8px;flex-wrap:nowrap"><div class="meter"><i style="width:${cp.pct ?? 0}%"></i></div><b>${cp.pct === null ? "—" : cp.pct.toFixed(0) + "%"}</b></div><div class="small mute" style="margin-top:8px">${cp.items.map((it) => `${esc(it.name)}: ${it.score ?? "—"}/${it.max}`).join(" · ") || "No scores yet"}</div></div>`).join("")}`; }).join("")
    + (att ? `<div class="card"><div class="row between"><b>Attendance</b><span>${att.P + att.L + att.E} of ${att.total} meetings</span></div><div class="small mute" style="margin-top:4px">${att.A} absent · ${att.L} late · ${att.E} excused</div></div>` : "")
    : `<div class="card empty">Your teacher hasn't published grades for ${esc(c.code)} yet. They appear here once published.</div>`);
}
function work() {
  const list = St.asg.filter((a) => !a.deleted && (St.view === "all" || St.classes.length < 2 || a.class_id === St.cls));
  if (!St.classes.length) return joinCard(true);
  return picker(true) + (list.map((a) => { const r = myRoster(a.class_id), s = St.subs.find((x) => x.assignment_id === a.id && x.roster_id === r?.id); const late = a.due_at && new Date() > new Date(a.due_at); return `<div class="card"><div class="row between"><b>${esc(a.title)}</b>${s ? (s.score !== null ? `<span class="tag ok">${s.score}/${a.max_score}</span>` : '<span class="tag ok">Handed in</span>') : late ? '<span class="tag bad">Past due</span>' : '<span class="tag warn">To do</span>'}</div><div class="small mute" style="margin-top:4px">${esc(clsOf(a.class_id)?.code || "")}${a.due_at ? " · due " + fmt(a.due_at) : ""} · ${a.max_score} points</div>${a.instructions ? `<p class="small" style="margin-top:8px;white-space:pre-wrap">${esc(a.instructions)}</p>` : ""}
    ${s ? `<div style="margin-top:8px">${(s.files || []).map((f) => `<button class="att" data-work="${esc(f.path)}">📄 ${esc(f.name)}</button>`).join("")}</div>${s.feedback ? `<p class="small" style="margin-top:8px"><b>Teacher:</b> ${esc(s.feedback)}</p>` : ""}${s.score === null ? `<label class="drop" style="margin-top:10px"><input type="file" data-up="${a.id}" multiple>Replace your work<span class="small">Up to ${MAX_FILE_MB} MB per file</span></label>` : ""}`
    : `<label class="drop" style="margin-top:12px"><input type="file" data-up="${a.id}" multiple><b>Tap to hand in your work</b><span class="small">PDF, Word, photos · up to ${MAX_FILE_MB} MB per file</span></label>`}</div>`; }).join("") || '<div class="card empty">No assignments yet.</div>');
}
function chat() {
  const c = clsOf(St.cls);
  if (!c) return joinCard(true);
  const r = myRoster(c.id);
  localStorage.setItem("guro-seen-" + St.user.id, String(Date.now()));
  St.unread = 0;
  const list = St.msgs.filter((m) => m.class_id === c.id && (St.chat === "teacher" ? m.roster_id === r.id : !m.roster_id));
  return picker() + `<div class="seg"><button data-chat="teacher" class="${St.chat === "teacher" ? "on" : ""}">${esc(c.teacher_name || "Teacher")}</button><button data-chat="class" class="${St.chat === "class" ? "on" : ""}">Class chat</button></div>
  ${St.chat === "class" && c.chat_locked ? '<p class="small mute">Only your teacher can post here.</p>' : ""}
  <div class="msgs" id="msgs">${list.map((m) => { const me = m.sender === St.user.id; return `<div class="bub ${me ? "me" : ""}">${!me && St.chat === "class" ? `<div class="who">${esc(m.from_teacher ? c.teacher_name || "Teacher" : m.sender_name)}</div>` : ""}${esc(m.body)}<small>${fmt(m.created_at)}</small></div>`; }).join("") || `<p class="empty">${St.chat === "teacher" ? "Send your teacher a message. Only you and your teacher see this." : "No messages yet."}</p>`}</div>
  ${St.chat === "class" && c.chat_locked ? "" : `<div class="composer"><div><input id="msgin" placeholder="${St.chat === "teacher" ? "Message your teacher" : "Message the class"}" autocomplete="off"><button class="btn pri" data-act="send">Send</button></div></div>`}`;
}

function paintTabs() {
  const tb = [["home", "Classes"], ["grades", "Grades"], ["work", "Work"], ["chat", "Chat"]];
  $("tabs").innerHTML = `<div>${tb.map((t) => `<button data-tab="${t[0]}" class="${St.tab === t[0] ? "on" : ""}">${svg(t[0])}${t[1]}${t[0] === "chat" && St.unread ? `<em>${St.unread}</em>` : ""}</button>`).join("")}</div>`;
}
function render() {
  if (!St.user) return authScreen();
  $("app").innerHTML = `<div class="shell"><div class="bar"><div class="mark">${MARK}</div><div class="grow"><b>Guro</b><div class="small mute">${esc(St.roster[0]?.name || St.user.email)}</div></div><button class="btn sm" data-act="menu">Account</button></div><div class="content" id="content">${{ home, grades, work, chat }[St.tab]()}</div></div><nav class="tabbar" id="tabs"></nav>`;
  paintTabs();
  if (St.tab === "chat") { const m = $("msgs"); if (m) m.scrollIntoView({ block: "end" }); scrollTo(0, document.body.scrollHeight); }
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
  const t = e.target.closest("[data-tab],[data-act],[data-mode],[data-chat],[data-mat],[data-work],[data-pick]");
  if (!t) return;
  const d = t.dataset;
  if (d.mode) { mode = d.mode; return authScreen(); }
  if (d.pick) { if (d.pick === "all") St.view = "all"; else { St.cls = d.pick; St.view = d.pick; } render(); return scrollTo(0, 0); }
  if (d.act === "tosignin") { mode = "in"; return authScreen(); }
  if (d.act === "resend") return resend(d.email, t);
  if (d.tab) { St.tab = d.tab; render(); scrollTo(0, 0); return; }
  if (d.chat) { St.chat = d.chat; return render(); }
  if (d.mat || d.work) return busy(t, "Opening", async () => { const { data, error } = await sb.storage.from(d.mat ? "materials" : "work").createSignedUrl(d.mat || d.work, 600); if (error) throw error; window.open(data.signedUrl, "_blank", "noopener"); });
  switch (d.act) {
    case "join": {
      const code = $("j_code").value.trim(), no = $("j_no").value.trim();
      if (!code) { $("j_code").classList.add("bad"); return notify("err", "Enter the class code"); }
      if (!no) { $("j_no").classList.add("bad"); return notify("err", "Enter your student number"); }
      return busy(t, "Joining", async () => { const { data, error } = await sb.rpc("join_class", { p_code: code, p_student_no: no }); if (error) throw error; await loadAll(); if (data.approved) { St.cls = data.class_id; render(); return notify("ok", `You're in ${data.code}`, `${data.title}. Welcome back, ${data.name.split(" ")[0]}!`); } St.tab = "home"; render(); notify("ok", "Request sent", `Your teacher will approve you for ${data.code}. Check back soon.`, 6000); });
    }
    case "send": {
      const body = $("msgin").value.trim(), c = clsOf(St.cls), r = myRoster(c.id);
      if (!body) return;
      return busy(t, "", async () => { const { data, error } = await sb.from("messages").insert({ class_id: c.id, roster_id: St.chat === "teacher" ? r.id : null, body }).select().single(); if (error) throw error; if (!St.msgs.some((x) => x.id === data.id)) St.msgs.push(data); render(); $("msgin")?.focus(); });
    }
    case "menu": {
      const dark = document.documentElement.classList.contains("dark");
      $("content").innerHTML = `<div class="card"><h2>Account</h2><p class="small mute" style="margin-top:6px">Signed in as ${esc(St.user.email)}</p><div style="display:grid;gap:10px;margin-top:14px"><button class="btn" data-act="theme">${dark ? "Light mode" : "Dark mode"}</button><button class="btn" data-act="refresh">Refresh</button><button class="btn" data-act="signout">Sign out</button></div></div><div class="card tint small mute">Guro shows only your own grades and work. Your teacher decides when grades are published.</div>` + joinCard(false);
      return;
    }
    case "theme": { const dk = !document.documentElement.classList.contains("dark"); document.documentElement.classList.toggle("dark", dk); document.documentElement.classList.toggle("light", !dk); localStorage.setItem("guro-student-theme", dk ? "dark" : "light"); return render(); }
    case "refresh": return busy(t, "Refreshing", async () => { await loadAll(); render(); notify("ok", "Up to date"); });
    case "signout": await sb.auth.signOut(); St.user = null; return render();
    case "forgot": { const email = $("a_email").value.trim(); if (!email) return notify("err", "Enter your email first"); const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: HERE }); return error ? notify("err", "Couldn't send", errText(error)) : notify("ok", "Check your email", "We sent a link to reset your password."); }
  }
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.id === "pickcls") { St.cls = t.value; return render(); }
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
document.addEventListener("keydown", (e) => { if (e.target.id === "msgin" && e.key === "Enter") { e.preventDefault(); document.querySelector("[data-act=send]")?.click(); } });

(async function start() {
  const th = localStorage.getItem("guro-student-theme");
  if (th) document.documentElement.classList.add(th);
  const kind = LANDING.hash.get("type"), forTeacher = LANDING.q.get("for") === "teacher";
  const { data } = await sb.auth.getSession();
  if (location.hash || location.search) history.replaceState(null, "", HERE);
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
  addEventListener("focus", () => { if (St.user) loadAll().then(render).catch(() => {}); });
})();
