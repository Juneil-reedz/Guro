// The teacher app's screens. Each view returns HTML from the data in memory (db.js).

import { esc, icon, hm, mins, days1, dayName, fmtDate, fmtTime, ago, bytes, todayISO, DAYS } from "./ui.js";
import { all, byId, ofClass, kv } from "./db.js";
import { compPct, termPct, transmute, passing, missingCount, attendanceOf, atRisk, finalPct, TERMS, DEFAULT_TRANS, PERIOD_SETS, termsOf, lastTerm, periodWeights } from "./grades.js";
import { accountActive, cardTrial, trialActive, daysLeft, SYNC, classShared, E2EE } from "./cloud.js";
import { STUDENT_SITE, PRICE_MONTHLY } from "./shared/config.js";

export const MARK = `<svg viewBox="0 0 32 32" fill="none" stroke="#1e3d36" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8c4-2 8-2 12 1 4-3 8-3 12-1v17c-4-2-8-2-12 1-4-3-8-3-12-1z"/><path d="M16 9v17"/></svg>`;
export const COLORS = ["#2f6fd6", "#c6402b", "#8a5cd6", "#1f7a4a", "#d9822b", "#0f8a8a", "#b8336a", "#5a6b2e"];

/* ---------- shared state of the screens ---------- */
export const S = {
  cls: { tab: "stream", term: "Midterm", filter: "all", att: "grid", taking: {}, takeDate: todayISO(), lesson: "syllabus", asg: null },
  msg: { reply: null, edit: null, key: null, q: "" },
  rep: { classId: null, term: "Midterm" },
  q: "",
};

export const classes = () => all("classes").filter((c) => !c.archived).sort((a, b) => (a.code || "").localeCompare(b.code || ""));
export const students = (cid) => ofClass("students", cid).sort((a, b) => (a.last || "").localeCompare(b.last || "") || (a.first || "").localeCompare(b.first || ""));
export const scoresOf = (cid) => byId("scores", cid)?.s || {};
export const attOf = (cid) => byId("attendance", cid) || { dates: [], m: {} };
const ini = (s) => (((s.first || "?")[0] || "") + ((s.last || "?")[0] || "")).toUpperCase();
// A student's photo from the student app when they've added one, otherwise their initials.
const face = (s) => (s?.photo ? `<img src="${esc(s.photo)}" alt="">` : ini(s));
const name = (s) => `${esc(s.last)}, ${esc(s.first)}`;
export const head = (t, p, right = "") => `<div class="head"><div><h1>${t}</h1>${p ? `<p>${p}</p>` : ""}</div>${right}</div>`;
const sched = (c) => `${days1(c.days)} ${hm(c.start)}–${hm(c.end)}`;
const empty = (title, text, btn = "") => `<div class="card empty-state"><div class="mark">${MARK}</div><h2>${title}</h2><p>${text}</p>${btn}</div>`;
const unread = () => all("messages").filter((m) => !m.read && !m.fromTeacher).length;

export function nav(k) {
  const items = [["today", "Today", "today"], ["classes", "My classes", "cls"], ["messages", "Messages", "chat"], ["schedule", "Schedule & tasks", "cal"], ["lessons", "Lessons & materials", "book"], ["reports", "Reports", "rep"]];
  const un = unread();
  return items.map((n) => `<a href="#${n[0]}" class="${k === n[0] ? "on" : ""}" title="${n[1]}">${icon(n[2])}<span>${n[1]}</span>${n[0] === "messages" && un ? `<span class="badge">${un}</span>` : ""}</a>`).join("")
    + (classes().length ? `<div class="lab">Classes</div>` + classes().map((c) => `<a class="cls ${k === "class-" + c.id ? "on" : ""}" href="#class-${c.id}" title="${esc(c.code)}"><span class="dot" style="background:${c.color}"></span><span>${esc(c.code)} · ${esc(c.section)}</span></a>`).join("") : "");
}

/* ---------- Today ---------- */
const pendingOf = (cid) => students(cid).filter((s) => s.pending);
function pendingRows(list, withClass) {
  return list.map(({ c, s }) => `<div class="pend"><div class="stu" style="--c:${c.color}"><div class="av" style="width:52px;height:52px">${face(s)}</div><div><b>${name(s)}</b><div class="small mute">${esc(s.no)}${withClass ? ` · ${esc(c.code)} ${esc(c.section)}` : ""} · signed in as <b>${esc(s.joinedEmail || "unknown")}</b></div></div></div><div class="row"><button class="btn sm pri" data-act="approve" data-id="${s.id}">Approve</button><button class="btn sm" data-act="deny" data-id="${s.id}">Not them</button></div></div>`).join("");
}
export function pendingCard(list, withClass) {
  if (!list.length) return "";
  return `<div class="card pendcard"><div class="row between"><div><h2>Waiting for your approval</h2><p>${list.length} student${list.length > 1 ? "s" : ""} joined with your class code. Approve only if the name, photo and email are really your student's.</p></div>${list.length > 1 ? `<button class="btn sm" data-act="approveall" data-ids="${list.map((x) => x.s.id).join(",")}">Approve all ${list.length}</button>` : ""}</div><div style="margin-top:12px">${pendingRows(list, withClass)}</div></div>`;
}

export function today() {
  const acc = kv("account") || {};
  const now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), d = dayName();
  const todays = classes().filter((c) => (c.days || []).includes(d)).sort((a, b) => (a.start || "").localeCompare(b.start || ""));
  const next = todays.find((c) => mins(c.start) > nowM);
  const greet = now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening";
  const first = (acc.name || "").replace(/^(prof\.?|professor|dr\.?|engr\.?|ma'?am|sir|mr\.?|ms\.?|mrs\.?|ustadh|ustadha)\s+/i, "").split(" ")[0];
  const risk = [], missing = [];
  let miss = 0, total = 0;
  for (const c of classes()) {
    const sc = scoresOf(c.id), att = attOf(c.id);
    for (const s of students(c.id)) {
      total++;
      miss += missingCount(c, S.cls.term, sc[s.id]);
      const a = attendanceOf(att, s.id);
      if (atRisk(c, "Midterm", sc[s.id], a)) risk.push({ c, s, p: termPct(c, "Midterm", sc[s.id]), a });
    }
  }
  const tasks = all("tasks").filter((t) => !t.done).sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
  const newWork = all("submissions").filter((x) => !x.seen && x.score == null).length;
  if (!classes().length) return `<section class="board"><div><div class="hi">${greet}${first ? ", " + esc(first) : ""}</div><h1>Welcome to E-Pandu</h1><p>Start by adding your first class. Then add your students, and E-Pandu keeps your class record, attendance and lessons in one place.</p></div><div class="row"><button class="btn chalk" data-act="newclass">+ Add your first class</button></div><div class="tray"></div></section>`;
  return `<section class="board"><div><div class="hi">${greet}${first ? ", " + esc(first) : ""}</div><h1>${todays.length ? `You have ${todays.length} class${todays.length > 1 ? "es" : ""} today` : "No classes today"}</h1><p>${now.toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}${next ? ` · Next: <b>${esc(next.code)}</b> at ${hm(next.start)}` : ""}</p></div>
   ${todays.length ? `<div class="row"><button class="btn chalk" data-act="quickatt" data-id="${(todays.find((c) => mins(c.end) > nowM) || todays[0]).id}">${icon("att")} Take attendance</button></div>` : ""}<div class="tray"></div></section>
  ${classes().filter(isLive).map((c) => liveBar(c, true)).join("")}
  ${pendingCard(classes().flatMap((c) => pendingOf(c.id).map((s) => ({ c, s }))), true)}
  <div class="kpis">
   <div class="card kpi"><div class="ic">${icon("cls")}</div><div class="n">${classes().length}</div><div class="l">Classes · ${total} students</div></div>
   <div class="card kpi ${risk.length ? "warn" : ""}"><div class="ic">${icon("warn")}</div><div class="n">${risk.length}</div><div class="l">At risk (failing or many absences)</div></div>
   <div class="card kpi"><div class="ic">${icon("rep")}</div><div class="n">${newWork || miss}</div><div class="l">${newWork ? "New work handed in" : "Scores not yet recorded"}</div></div>
   <div class="card kpi"><div class="ic">${icon("task")}</div><div class="n">${tasks.length}</div><div class="l">Tasks to do${tasks[0]?.due ? " · next due " + fmtDate(tasks[0].due) : ""}</div></div>
  </div>
  <div class="g2">
   <div class="card"><h2>Today's classes</h2><p>Open a class to see its record.</p><div class="timeline" style="margin-top:16px">
    ${todays.map((c) => { const st = mins(c.end) <= nowM ? "done" : mins(c.start) <= nowM ? "now" : ""; return `<div class="slot ${st}"><div class="t">${hm(c.start)}<small>to ${hm(c.end)}</small></div><div><b><span style="color:${c.color}">${esc(c.code)}</span> ${esc(c.title)}</b><div class="small mute">${esc(c.section)}${c.room ? " · " + esc(c.room) : ""} · ${students(c.id).length} students</div></div><div class="row">${st === "done" ? '<span class="tag ok">Done</span>' : st === "now" ? '<span class="tag warn">Now</span>' : ""}<a class="btn sm" href="#class-${c.id}">Open</a></div></div>`; }).join("") || '<p class="mute">Enjoy the day. Use it to plan lessons or check work.</p>'}</div></div>
   <div class="card"><div class="row between"><h2>To do</h2><a class="btn sm" href="#schedule">All tasks</a></div><div style="margin-top:8px">${tasks.slice(0, 5).map(taskRow).join("") || '<p class="mute" style="padding:14px 0">Nothing to do. Add tasks in Schedule & tasks.</p>'}</div></div>
  </div>
  ${risk.length ? `<div class="card"><h2>Needs your attention</h2><p>Students failing the midterm so far or above the absence limit.</p><div class="scroll" style="margin-top:14px"><table><tr><th>Student</th><th>Class</th><th class="num">Midterm so far</th><th class="num">Absences</th><th></th></tr>
   ${risk.slice(0, 12).map(({ c, s, p, a }) => `<tr class="click" data-goto="class-${c.id}"><td><div class="stu" style="--c:${c.color}"><div class="av">${face(s)}</div><b>${name(s)}</b></div></td><td>${esc(c.code)} · ${esc(c.section)}</td><td class="num">${p !== null ? p.toFixed(1) + "% · " + transmute(c, p) : "—"}</td><td class="num">${a.A} of ${a.total}</td><td>${p !== null && !passing(c, p) ? '<span class="tag bad">Failing</span>' : ""} ${a.absentPct > (c.absLimit ?? 20) ? '<span class="tag warn">Absences</span>' : ""}</td></tr>`).join("")}</table></div></div>` : ""}`;
}
export const taskRow = (t) => { const c = byId("classes", t.classId); return `<div class="task ${t.done ? "done" : ""}"><input type="checkbox" data-task="${t.id}" ${t.done ? "checked" : ""} aria-label="Done"><div><b>${esc(t.title)}</b><div class="small mute">${c ? `<span style="color:${c.color};font-weight:600">${esc(c.code)}</span> · ` : ""}${t.due ? "Due " + fmtDate(t.due, { weekday: "short", month: "short", day: "numeric" }) : "No due date"}${t.remind ? " · reminder on" : ""}</div></div><div class="row">${t.important && !t.done ? '<span class="tag bad">Important</span>' : ""}<button class="btn sm" data-act="edittask" data-id="${t.id}">Edit</button></div></div>`; };

/* ---------- My classes ---------- */
export function classList() {
  const archived = all("classes").filter((c) => c.archived);
  return head("My classes", classes()[0]?.termLabel || "", `<button class="btn pri" data-act="newclass">+ Add a class</button>`) + (classes().length ? `<div class="g3">${classes().map((c) => {
    const sc = scoresOf(c.id), att = attOf(c.id), st = students(c.id);
    const ps = st.map((s) => termPct(c, "Midterm", sc[s.id])).filter((p) => p !== null);
    const risk = st.filter((s) => atRisk(c, "Midterm", sc[s.id], attendanceOf(att, s.id))).length;
    return `<a class="card classcard" href="#class-${c.id}" style="--c:${c.color}"><div><div class="code">${esc(c.code)} · ${esc(c.section)}</div><h3>${esc(c.title)}</h3><div class="small mute" style="margin-top:4px">${sched(c)}${c.room ? " · " + esc(c.room) : ""}</div></div>
    <div class="minis"><div><b>${st.length}</b><span>Students</span></div><div><b>${ps.length ? (ps.reduce((a, b) => a + b, 0) / ps.length).toFixed(1) + "%" : "—"}</b><span>Class average</span></div><div><b style="color:${risk ? "var(--red)" : "inherit"}">${risk}</b><span>At risk</span></div></div></a>`;
  }).join("")}</div>` : empty("No classes yet", "Add each class you teach this semester: the subject, section and schedule.", `<button class="btn pri" data-act="newclass">+ Add a class</button>`))
  + (archived.length ? `<div class="card"><h2>Archived classes</h2><div class="list" style="margin-top:8px">${archived.map((c) => `<div class="row between" style="padding:12px 0"><span>${esc(c.code)} · ${esc(c.section)} · ${esc(c.title)} <span class="mute small">${esc(c.termLabel || "")}</span></span><div class="row">${c.deleting ? "" : `<button class="btn sm" data-act="unarchive" data-id="${c.id}">Bring back</button>`}<button class="btn sm danger" data-act="prepare-class-delete" data-id="${c.id}">${c.deleting ? "Finish deletion" : "Delete permanently"}</button></div></div>`).join("")}</div></div>` : "");
}

export function classForm(c) {
  const x = c || { code: "", title: "", section: "", room: "", color: COLORS[classes().length % COLORS.length], days: ["Mon", "Wed", "Fri"], start: "08:00", end: "09:00", termLabel: classes()[0]?.termLabel || "1st Semester · SY 2026–2027" };
  return `<div class="row between"><h2>${c ? "Edit class" : "Add a class"}</h2><button class="btn sm" data-act="close">Close</button></div>
  <div class="form"><label>Subject code<input id="k_code" value="${esc(x.code)}" placeholder="e.g. IT 213"></label><label>Section<input id="k_sec" value="${esc(x.section)}" placeholder="e.g. BSIT 2B"></label></div>
  <label>Subject title<input id="k_title" value="${esc(x.title)}" placeholder="e.g. Data Structures & Algorithms"></label>
  <div><div class="note" style="margin-bottom:8px">Days</div><div class="daychips">${DAYS.map((d) => `<label><input type="checkbox" name="kday" value="${d}" ${(x.days || []).includes(d) ? "checked" : ""}>${d}</label>`).join("")}</div></div>
  <div class="form"><label>Starts<input type="time" id="k_start" value="${x.start}"></label><label>Ends<input type="time" id="k_end" value="${x.end}"></label><label>Room<input id="k_room" value="${esc(x.room)}" placeholder="e.g. R-304"></label></div>
  <label>Semester<input id="k_term" value="${esc(x.termLabel)}"></label>
  <div><div class="note" style="margin-bottom:8px">Colour</div><div class="swatches">${COLORS.map((col) => `<label style="background:${col}"><input type="radio" name="kcol" value="${col}" ${col === x.color ? "checked" : ""}></label>`).join("")}</div></div>
  <div class="row"><button class="btn pri" data-act="saveclass" data-id="${c?.id || ""}">${c ? "Save changes" : "Add class"}</button>${c ? `<button class="btn" data-act="archiveclass" data-id="${c.id}">Archive class</button>` : ""}<button class="btn" data-act="close">Cancel</button></div>`;
}

/* ---------- a class ---------- */
// A class is "live" while its meeting is on (meetings older than 6 hours are treated as ended).
export const isLive = (c) => !!c?.liveUrl && c.liveSince && Date.now() - new Date(c.liveSince).getTime() < 6 * 3600e3;
export function liveBar(c, withName) {
  if (!isLive(c)) return "";
  return `<div class="livebar"><span class="livedot"></span><div><b>${withName ? esc(c.code) + " · " : ""}${esc(c.liveTitle || "Class meeting")} is live</b><small>Started ${fmtTime(c.liveSince)}. Students got a notification and can tap Join. Share your screen in the meeting to present.</small></div><div class="row"><button class="btn sm" data-act="openlive" data-id="${c.id}">${icon("video")} Open meeting</button><button class="btn sm" data-act="copylive" data-id="${c.id}">Copy link</button><button class="btn sm danger" data-act="endlive" data-id="${c.id}">End meeting</button></div></div>`;
}
export function meetForm(c) {
  return `<div class="row between"><h2>Start a meeting for ${esc(c.code)}</h2><button class="btn sm" data-act="close">Close</button></div>
  <p class="mute">Students in ${esc(c.code)} · ${esc(c.section)} get a notification and a Join button. The meeting opens in its own window, so you can keep using E-Pandu while you teach.</p>
  <label>What's it for<input id="m_title" value="Class meeting" placeholder="e.g. Online class: Stacks and queues"></label>
  <label class="check"><input type="radio" name="m_kind" value="guro" checked> <span><b>E-Pandu meeting</b> (free, no time limit). The first time, Jitsi asks you to sign in with Google, GitHub or Facebook to start it. Students don't need an account.</span></label>
  <label class="check"><input type="radio" name="m_kind" value="own"> <span><b>My own link</b> (Google Meet, Zoom, Teams…)</span></label>
  <input id="m_url" placeholder="Paste your meeting link, e.g. https://meet.google.com/abc-defg-hij" hidden>
  <div class="card tint small"><b>To present:</b> in the meeting, click <b>Share screen</b> and pick your PowerPoint or a window. Students see it while you keep working.</div>
  <div class="row"><button class="btn pri" data-act="golive" data-id="${c.id}">${icon("video")} Start and notify students</button><button class="btn" data-act="close">Cancel</button></div>`;
}

export function classPage(id) {
  const c = byId("classes", id);
  if (!c || c.deleting) return classList();
  if (!termsOf(c).includes(S.cls.term)) S.cls.term = termsOf(c).includes("Midterm") ? "Midterm" : termsOf(c)[0];
  const tabs = [["stream", "Stream"], ["record", "Class record"], ["work", "Assignments"], ["students", "Students"], ["attendance", "Attendance"], ["lessons", "Lessons & materials"], ["grading", "Grading setup"]];
  const body = { stream: streamTab, record: recordTab, work: workTab, students: studentsTab, attendance: attTab, lessons: lessonsTab, grading: gradingTab }[S.cls.tab](c);
  return `<div class="head"><div><div style="color:${c.color};font-weight:700">${esc(c.code)} · ${esc(c.section)}</div><h1>${esc(c.title)}</h1><p>${sched(c)}${c.room ? " · " + esc(c.room) : ""} · ${students(c.id).length} students</p></div><div class="row"><button class="btn" data-act="editclass" data-id="${c.id}">Edit class</button>${!classShared(c.id) ? `<button class="btn" data-act="shareclass" data-id="${c.id}">Share with students</button>` : ""}${isLive(c) ? "" : `<button class="btn" data-act="startmeet" data-id="${c.id}">${icon("video")} Start meeting</button>`}<button class="btn chalk" data-act="quickatt" data-id="${c.id}">${icon("att")} Take attendance</button></div></div>
  ${liveBar(c)}
  <div class="tabs">${tabs.map((t) => `<button data-ctab="${t[0]}" class="${S.cls.tab === t[0] ? "on" : ""}">${t[1]}</button>`).join("")}</div>${body}`;
}

function streamTab(c) {
  const posts = ofClass("posts", c.id).sort((a, b) => (b.created || "").localeCompare(a.created || ""));
  const st = students(c.id), joined = st.filter((s) => s.joined).length;
  return `<div class="g2"><div style="display:grid;gap:20px"><div class="card"><h2>Post to the class</h2><p>Students see it on the student app. If you're offline, it's posted when you reconnect.</p>
   <input id="ptitle" placeholder="Title, e.g. No class on Friday" style="margin-top:14px"><textarea id="pbody" placeholder="Write your announcement" style="margin-top:10px"></textarea>
   <div id="pfiles" class="chips" style="margin-top:10px"></div>
   <div class="row between" style="margin-top:12px"><button class="btn sm" data-act="attach" data-id="${c.id}">${icon("clip")} Attach files</button><button class="btn pri" data-act="post" data-id="${c.id}">Post</button></div></div>
   <div class="card">${posts.map((p) => `<div class="post"><div class="row between"><b style="font-size:17px">${esc(p.title)}</b><span class="row"><span class="small mute">${fmtDate(p.created, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span><button class="btn sm" data-act="delpost" data-id="${p.id}">Delete</button></span></div>${p.body ? `<p style="white-space:pre-wrap">${esc(p.body)}</p>` : ""}${p.files?.length ? `<div class="chips">${p.files.map((f, i) => `<button class="att-chip" style="border:0;cursor:pointer" data-act="openpostfile" data-id="${p.id}" data-i="${i}">📄 ${esc(f.name)}</button>`).join("")}</div>` : ""}${p._dirty ? '<div class="small" style="color:var(--chalk-d);font-weight:600">Waiting to sync</div>' : ""}</div>`).join("") || '<p class="empty">No posts yet.</p>'}</div></div>
   <div class="card"><h2>Student app</h2><p>How students join this class.</p><div class="card tint" style="margin-top:14px;text-align:center"><div class="small mute">Class code</div><div style="font-size:34px;font-weight:700;letter-spacing:.08em">${esc(c.joinCode.slice(0, 3) + "-" + c.joinCode.slice(3))}</div><div class="small mute">Students enter it once, with their student number.</div></div>
   <div class="row between" style="margin-top:16px"><span>Joined</span><b>${joined} of ${st.length}</b></div><div class="meter" style="margin-top:8px"><i style="width:${st.length ? (joined / st.length) * 100 : 0}%"></i></div>
   <div class="row" style="margin-top:16px"><button class="btn sm" data-act="copyinvite" data-id="${c.id}">Copy invite message</button></div>
   <label class="check" style="margin-top:16px"><input type="checkbox" data-chatlock="${c.id}" ${c.chatLocked ? "checked" : ""}> Only I can post in the class chat</label></div></div>`;
}

function recordTab(c) {
  const term = S.cls.term, comps = c.terms?.[term]?.comps || [], sc = scoresOf(c.id), att = attOf(c.id);
  const st = students(c.id).filter((s) => S.cls.filter === "all" || (S.cls.filter === "risk" && atRisk(c, term, sc[s.id], attendanceOf(att, s.id))) || (S.cls.filter === "missing" && missingCount(c, term, sc[s.id])));
  const pub = c.published?.[term], pend = c.pending?.[term];
  const pubbar = pend ? `<div class="pubbar"><div><b>${pend === "hide" ? "Hiding" : "Publishing"} ${term.toLowerCase()} grades…</b><div class="small mute">This finishes the next time E-Pandu syncs.</div></div></div>`
    : pub ? `<div class="pubbar"><div><b>Students can see their ${term.toLowerCase()} grades</b><div class="small mute">Published ${fmtDate(pub, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. Later changes stay private until you publish again.</div></div><div class="row"><button class="btn sm" data-act="unpub" data-id="${c.id}">Hide from students</button><button class="btn sm pri" data-act="pub" data-id="${c.id}">Publish changes</button></div></div>`
    : `<div class="pubbar no"><div><b>Students can't see these grades yet</b><div class="small mute">Finish encoding, then publish. Each student sees only their own scores.</div></div><button class="btn sm pri" data-act="pub" data-id="${c.id}">Publish ${term.toLowerCase()} grades</button></div>`;
  const items = comps.flatMap((cp) => cp.items);
  if (!students(c.id).length) return empty("No students yet", "Add your students first, then their scores go here.", `<button class="btn pri" data-ctab="students">Go to Students</button>`);
  return `<div class="row between"><div class="row"><div class="seg">${termsOf(c).map((t) => `<button data-term="${t}" class="${term === t ? "on" : ""}">${t}</button>`).join("")}</div><div class="seg"><button data-filter="all" class="${S.cls.filter === "all" ? "on" : ""}">Everyone</button><button data-filter="missing" class="${S.cls.filter === "missing" ? "on" : ""}">Missing scores</button><button data-filter="risk" class="${S.cls.filter === "risk" ? "on" : ""}">At risk</button></div></div>
   <button class="btn sm" data-act="additem" data-id="${c.id}">+ Add a quiz, activity or exam</button></div>${pubbar}
  ${items.length ? `<div class="card" style="padding:0;overflow:hidden"><div class="scroll"><table class="gb">
   <tr><th class="name" rowspan="2">Student</th>${comps.map((cp) => `<th class="grp" colspan="${cp.items.length + 1}" style="--c:${c.color}">${esc(cp.name)} · ${cp.w}%</th>`).join("")}<th class="grp" colspan="${term === lastTerm(c) ? 4 : 2}" style="--c:#f2c94c">${term}</th></tr>
   <tr>${comps.map((cp) => cp.items.map((it) => `<th class="item" data-act="edititem" data-id="${it.id}" title="Click to rename or remove">${esc(it.name)}${it.assignmentId ? " 📎" : ""}<div class="mute" style="font-weight:500">/${it.max}</div></th>`).join("") + "<th>%</th>").join("")}<th>%</th><th>Grade</th>${term === lastTerm(c) ? "<th>Final %</th><th>Final</th>" : ""}</tr>
   ${st.map((s) => { const ss = sc[s.id] || {}, tp = termPct(c, term, ss), fp = term === lastTerm(c) ? finalPct(c, ss) : null; return `<tr><td class="name"><div class="stu" style="--c:${c.color}"><div class="av">${face(s)}</div><div><b>${name(s)}</b><div class="small mute">${esc(s.no)}</div></div></div></td>
    ${comps.map((cp) => cp.items.map((it) => { const v = ss[it.id]; const has = v !== undefined && v !== null && v !== ""; return `<td><input data-sc="${s.id}|${it.id}" data-max="${it.max}" value="${has ? v : ""}" inputmode="decimal" class="${has ? (v / it.max < 0.6 ? "low" : "") : "empty"}" aria-label="${esc(s.first)} ${esc(it.name)}"></td>`; }).join("") + `<td class="calc" data-cp="${s.id}|${cp.id}">${compPct(cp, ss) === null ? "—" : compPct(cp, ss).toFixed(0)}</td>`).join("")}
    <td class="calc" data-tp="${s.id}">${tp === null ? "—" : tp.toFixed(1)}</td><td class="calc final" data-tg="${s.id}" style="${tp !== null && !passing(c, tp) ? "color:var(--red)" : ""}">${transmute(c, tp)}</td>${term === lastTerm(c) ? `<td class="calc" data-fp="${s.id}">${fp === null ? "—" : fp.toFixed(1)}</td><td class="calc final" data-fg="${s.id}">${transmute(c, fp)}</td>` : ""}</tr>`; }).join("") || '<tr><td class="empty" colspan="40">No students match this filter.</td></tr>'}
  </table></div></div>
  <div class="legend"><span>Type a score, then press Enter to go down. It saves by itself.</span><span>Striped: not yet recorded</span><span style="color:var(--red)">Red: below 60% of the item</span><span>Click a column heading to rename or remove it.</span></div>`
  : empty(`No ${term.toLowerCase()} scores yet`, `Add the first quiz, activity or exam when you give it. Parts and weights are set in Grading setup.`, `<button class="btn pri" data-act="additem" data-id="${c.id}">+ Add a quiz, activity or exam</button>`)}`;
}

export function itemForm(c, it) {
  const term = S.cls.term, comps = c.terms[term].comps;
  const cp = it ? comps.find((x) => x.items.some((y) => y.id === it.id)) : comps[0];
  return `<h2>${it ? "Edit " + esc(it.name) : "Add a score column"}</h2>
  <div class="form"><label>Part<select id="i_comp">${comps.map((x) => `<option value="${x.id}" ${x.id === cp?.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label><label>Name<input id="i_name" value="${esc(it?.name || "")}" placeholder="e.g. Quiz 3"></label><label>Highest possible score<input id="i_max" value="${it?.max ?? ""}" inputmode="numeric" placeholder="e.g. 20"></label><label>Date given<input type="date" id="i_date" value="${it?.date || todayISO()}"></label></div>
  <div class="row"><button class="btn pri" data-act="saveitem" data-id="${it?.id || ""}">${it ? "Save" : "Add column"}</button>${it ? `<button class="btn danger" data-act="delitem" data-id="${it.id}">Remove column</button>` : ""}<button class="btn" data-act="close">Cancel</button></div>`;
}

function workTab(c) {
  const list = ofClass("assignments", c.id).sort((a, b) => (b.created || "").localeCompare(a.created || ""));
  if (!list.find((x) => x.id === S.cls.asg)) S.cls.asg = list[0]?.id;
  const a = list.find((x) => x.id === S.cls.asg);
  let sub = "";
  if (a) {
    const subs = all("submissions").filter((x) => x.assignmentId === a.id);
    const rows = students(c.id).map((s) => { const x = subs.find((y) => y.studentId === s.id); const late = x && a.due && new Date(x.submittedAt) > new Date(a.due); return { s, x, st: !x ? "none" : late ? "late" : "on" }; });
    const n = (k) => rows.filter((r) => r.st === k).length;
    const item = a.itemId && c.terms?.[a.term]?.comps.flatMap((cp) => cp.items).find((i) => i.id === a.itemId);
    sub = `<div class="card"><div class="row between"><div><h2>${esc(a.title)}</h2><p class="mute" style="margin-top:6px">${a.due ? "Due " + fmtDate(a.due, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " · " : ""}out of ${a.max}${item ? ` · scores go to <b>${esc(item.name)}</b> (${esc(a.term)}) in the class record` : ""}</p>${a.instructions ? `<p style="margin-top:10px;white-space:pre-wrap">${esc(a.instructions)}</p>` : ""}<div class="row" style="margin-top:10px">${(a.files || []).map((f, i) => `<button class="btn sm" data-act="openasgfile" data-id="${a.id}" data-i="${i}">📄 ${esc(f.name)}</button>`).join("")}<button class="btn sm" data-act="asgaddfiles" data-id="${a.id}">${icon("clip")} ${(a.files || []).length ? "Add more files" : "Attach files"}</button></div></div><div class="row"><span class="tag ok">${n("on")} on time</span><span class="tag warn">${n("late")} late</span><span class="tag bad">${n("none")} not yet</span><button class="btn sm" data-act="delasg" data-id="${a.id}">Delete</button></div></div>
   <div class="scroll" style="margin-top:16px"><table><tr><th>Student</th><th>Status</th><th class="hide-sm">Files</th><th class="num">Score</th></tr>${rows.map((r) => `<tr><td><div class="stu" style="--c:${c.color}"><div class="av">${face(r.s)}</div><div><b>${name(r.s)}</b>${r.x ? `<div class="small mute">${fmtDate(r.x.submittedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>` : ""}</div></div></td><td>${r.st === "on" ? '<span class="tag ok">Handed in</span>' : r.st === "late" ? '<span class="tag warn">Late</span>' : `<span class="tag ${r.s.joined ? "bad" : ""}">${r.s.joined ? "Not yet" : "Not on the app"}</span>`}</td><td class="hide-sm">${(r.x?.files || []).map((f, i) => `<button class="btn sm" data-act="openwork" data-id="${r.x.id}" data-i="${i}">📄 ${esc(f.name)}</button>`).join(" ")}${r.x?.note ? `<div class="small mute">“${esc(r.x.note)}”</div>` : ""}</td><td class="num">${r.x ? `<input style="width:90px;text-align:right;min-height:38px" value="${r.x.score ?? ""}" placeholder="/${a.max}" data-subscore="${r.x.id}" inputmode="decimal">` : ""}</td></tr>`).join("")}</table></div>
   <p class="note" style="margin-top:14px">Scores save when you leave the box and go to students after the next sync${item ? ", and into the class record right away" : ""}. Files open from the internet; use Download all to keep copies on this computer.</p><div class="row" style="margin-top:8px"><button class="btn sm" data-act="downloadall" data-id="${a.id}">Download all files</button></div></div>`;
  }
  return `<div class="row between"><div class="seg">${list.map((x) => `<button data-asg="${x.id}" class="${x.id === S.cls.asg ? "on" : ""}">${esc(x.title.length > 26 ? x.title.slice(0, 24) + "…" : x.title)}</button>`).join("")}</div><button class="btn pri" data-act="newasg" data-id="${c.id}">+ New assignment</button></div>${sub || empty("No assignments yet", "Create one, and students hand in their work from the student app. You score it here.", "")}`;
}

export function asgForm(c) {
  const comps = c.terms[S.cls.term].comps;
  return `<div class="row between"><h2>New assignment</h2><button class="btn sm" data-act="close">Close</button></div>
  <label>Title<input id="a_title" placeholder="e.g. Lab 3: Linked list operations"></label><label>Instructions<textarea id="a_ins" placeholder="What to do and what to hand in"></textarea></label>
  <div class="form"><label>Due<input type="datetime-local" id="a_due"></label><label>Highest score<input id="a_max" value="50" inputmode="numeric"></label><label>Grading period<select id="a_term">${termsOf(c).map((t) => `<option ${t === S.cls.term ? "selected" : ""}>${t}</option>`).join("")}</select></label><label>Counts under<select id="a_comp">${comps.map((x) => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join("")}<option value="">Not in the class record</option></select></label></div>
  <div class="row"><button class="btn sm" data-act="attachasg" data-id="${c.id}">${icon("clip")} Attach files</button><span id="afiles" class="row"></span></div>
  <div class="row"><button class="btn pri" data-act="saveasg" data-id="${c.id}">Create assignment</button><button class="btn" data-act="close">Cancel</button></div>`;
}

function studentsTab(c) {
  const sc = scoresOf(c.id), att = attOf(c.id), st = students(c.id);
  return `${pendingCard(pendingOf(c.id).map((s) => ({ c, s })), false)}<div class="row between"><p class="mute">${st.length} students, by last name. ${st.filter((s) => s.joined).length} on the student app.</p><div class="row"><button class="btn sm" data-act="importstu" data-id="${c.id}">Paste a list</button><button class="btn sm pri" data-act="addstu" data-id="${c.id}">+ Add student</button></div></div>
  ${st.length ? `<div class="card"><div class="scroll"><table><tr><th>Student</th><th class="hide-sm">Student no.</th><th class="num">Midterm so far</th><th class="num">Attendance</th><th class="hide-sm">App</th><th></th></tr>
  ${st.map((s) => { const p = termPct(c, "Midterm", sc[s.id]), a = attendanceOf(att, s.id); return `<tr class="click" data-stud="${s.id}"><td><div class="stu" style="--c:${c.color}"><div class="av">${face(s)}</div><b>${name(s)}</b></div></td><td class="hide-sm">${esc(s.no)}</td><td class="num">${p === null ? "—" : p.toFixed(1) + "% · " + transmute(c, p)}</td><td class="num">${a.total ? Math.round(((a.P + a.L + a.E) / a.total) * 100) + "%" : "—"}</td><td class="hide-sm">${s.joined ? '<span class="tag ok">Joined</span>' : s.pending ? '<span class="tag warn">Waiting for you</span>' : '<span class="tag">Not yet</span>'}</td><td>${p !== null && !passing(c, p) ? '<span class="tag bad">Failing</span>' : ""}${a.absentPct > (c.absLimit ?? 20) ? ' <span class="tag warn">Absences</span>' : ""}</td></tr>`; }).join("")}</table></div></div>`
  : empty("No students yet", "Add them one by one, or paste the class list from Excel or the Registrar's list.", `<div class="row"><button class="btn" data-act="importstu" data-id="${c.id}">Paste a list</button><button class="btn pri" data-act="addstu" data-id="${c.id}">+ Add student</button></div>`)}`;
}

export function studentDetail(c, s) {
  const sc = scoresOf(c.id)[s.id] || {}, a = attendanceOf(attOf(c.id), s.id);
  return `<div class="row between"><div class="stu" style="--c:${c.color}"><div class="av" style="width:48px;height:48px">${face(s)}</div><div><h2>${esc(s.first)} ${esc(s.last)}</h2><div class="mute">${esc(s.no)} · ${esc(c.code)} ${esc(c.section)}</div></div></div><button class="btn sm" data-act="close">Close</button></div>
   <div class="joinbox">${s.pending ? `<div><b>Waiting for your approval</b><div class="small mute">Joined as ${esc(s.joinedEmail || "a student account")}. Approve only if this is really your student.</div></div><div class="row" style="flex:none"><button class="btn sm pri" data-act="approve" data-id="${s.id}">Approve</button><button class="btn sm" data-act="deny" data-id="${s.id}">Not them</button></div>` : s.joined ? `<div><b>On the student app</b><div class="small mute">Joined as ${esc(s.joinedEmail || "a student account")}. If this isn't the student's own email, disconnect it and the right account can join again.</div></div><button class="btn sm danger" data-act="unjoin" data-id="${s.id}">Disconnect</button>` : `<div><b>Not on the student app yet</b><div class="small mute">They join with your class code and student number ${esc(s.no)}.</div></div>`}</div>
   ${termsOf(c).map((t) => { const p = termPct(c, t, sc); return `<div class="row between"><span>${t}</span><b style="font-size:20px">${p === null ? "—" : p.toFixed(1) + "% · " + transmute(c, p)}</b></div>`; }).join("")}
   <div class="row between"><span>Attendance</span><b>${a.P} present · ${a.L} late · ${a.A} absent · ${a.E} excused</b></div>
   <label>Private notes (only you see these)<textarea id="s_notes" placeholder="e.g. Talked to parent on Nov 20; needs to submit Lab 3.">${esc(s.notes || "")}</textarea></label>
   <div class="form"><label>Student no.<input id="s_no" value="${esc(s.no)}"></label><label>Last name<input id="s_last" value="${esc(s.last)}"></label><label>First name<input id="s_first" value="${esc(s.first)}"></label></div>
   <div class="row"><button class="btn pri" data-act="savestu" data-id="${s.id}">Save</button><button class="btn" data-act="msgstudent" data-id="${s.id}">Message</button><button class="btn danger" data-act="delstu" data-id="${s.id}">Remove from class</button></div>`;
}

function attTab(c) {
  const att = attOf(c.id), st = students(c.id);
  if (S.cls.att === "take") return takeAtt(c, att, st);
  if (!st.length) return empty("No students yet", "Add students first.", `<button class="btn pri" data-ctab="students">Go to Students</button>`);
  const dates = [...att.dates].sort();
  return `<div class="row between"><div class="legend"><span><span class="mk P" style="display:inline-grid;place-items:center">P</span> Present</span><span><span class="mk L" style="display:inline-grid;place-items:center">L</span> Late</span><span><span class="mk A" style="display:inline-grid;place-items:center">A</span> Absent</span><span><span class="mk E" style="display:inline-grid;place-items:center">E</span> Excused</span><span>Click a mark to change it.</span></div><button class="btn chalk" data-act="quickatt" data-id="${c.id}">Take attendance</button></div>
  ${dates.length ? `<div class="card" style="padding:0;overflow:hidden"><div class="scroll"><table class="att"><tr><th style="position:sticky;left:0;background:var(--panel);z-index:2">Student</th>${dates.map((d) => `<th style="text-align:center;cursor:pointer" data-act="deldate" data-date="${d}" title="Click to remove this day">${fmtDate(d)}</th>`).join("")}<th class="num">Absent</th><th class="num">Late</th></tr>
  ${st.map((s) => { const a = attendanceOf(att, s.id); return `<tr><td style="position:sticky;left:0;background:var(--card);min-width:200px;z-index:1"><b>${name(s)}</b></td>${dates.map((d) => { const m = att.m?.[s.id]?.[d] || "P"; return `<td class="m" style="text-align:center"><button class="mk ${m}" data-mk="${s.id}|${d}">${m}</button></td>`; }).join("")}<td class="num">${a.A ? `<span class="tag ${a.absentPct > (c.absLimit ?? 20) ? "bad" : ""}">${a.A}</span>` : "0"}</td><td class="num">${a.L}</td></tr>`; }).join("")}</table></div></div>
  <p class="note">Students absent for more than ${c.absLimit ?? 20}% of meetings are flagged. Change the limit in Grading setup.</p>`
  : empty("No attendance yet", "Take attendance at the start of each meeting. Everyone starts as present, so you only tap the exceptions.", `<button class="btn chalk" data-act="quickatt" data-id="${c.id}">Take attendance</button>`)}`;
}
function takeAtt(c, att, st) {
  const T = S.cls.taking;
  for (const s of st) if (!T[s.id]) T[s.id] = att.m?.[s.id]?.[S.cls.takeDate] || "P";
  const n = (k) => st.filter((s) => T[s.id] === k).length;
  return `<div class="card"><div class="row between"><div><h2>Attendance for <input type="date" id="takedate" value="${S.cls.takeDate}" style="width:auto;display:inline-block;min-height:38px"></h2><p class="mute" style="margin-top:6px">Everyone starts as present. Tap only those who are late, absent or excused.</p></div><div class="row"><span class="tag ok">${n("P")} present</span><span class="tag warn">${n("L")} late</span><span class="tag bad">${n("A")} absent</span><span class="tag blue">${n("E")} excused</span></div></div>
  <div style="margin-top:10px">${st.map((s) => `<div class="take"><div class="stu" style="--c:${c.color}"><div class="av">${face(s)}</div><b>${name(s)}</b></div><div class="seg">${["P", "L", "A", "E"].map((k) => `<button class="${k} ${T[s.id] === k ? "on" : ""}" data-tk="${s.id}|${k}" title="${{ P: "Present", L: "Late", A: "Absent", E: "Excused" }[k]}">${k}</button>`).join("")}</div></div>`).join("")}</div>
  <div class="row" style="margin-top:18px"><button class="btn pri" data-act="saveatt" data-id="${c.id}">Save attendance</button><button class="btn" data-act="cancelatt">Cancel</button></div></div>`;
}

function lessonsTab(c) {
  const t = S.cls.lesson;
  const sub = `<div class="seg"><button data-ltab="syllabus" class="${t === "syllabus" ? "on" : ""}">Syllabus</button><button data-ltab="files" class="${t === "files" ? "on" : ""}">Materials</button><button data-ltab="bank" class="${t === "bank" ? "on" : ""}">Question bank</button></div>`;
  if (t === "syllabus") {
    const weeks = ofClass("weeks", c.id).sort((a, b) => a.week - b.week);
    return `<div class="row between">${sub}<button class="btn sm pri" data-act="addweek" data-id="${c.id}">+ Add week</button></div><div class="card">${weeks.map((w) => `<div class="week"><div class="wk">Week ${w.week}</div><div><b>${esc(w.topic)}</b>${w.notes ? `<div class="small mute">${esc(w.notes)}</div>` : ""}</div><div class="row"><button class="tag ${w.status === "taught" ? "ok" : ""}" data-wk="${w.id}" style="border:0;cursor:pointer">${w.status === "taught" ? "Taught ✓" : "Planned"}</button><button class="btn sm" data-act="editweek" data-id="${w.id}">Edit</button></div></div>`).join("") || '<p class="empty">Add the topics of each week to track where you are in the syllabus.</p>'}${weeks.length ? `<p class="note" style="margin-top:12px">${weeks.filter((w) => w.status === "taught").length} of ${weeks.length} weeks taught.</p>` : ""}</div>`;
  }
  if (t === "files") {
    const files = ofClass("files", c.id);
    return `<div class="row between">${sub}<button class="btn sm pri" data-act="addfiles" data-id="${c.id}">+ Add files</button></div><p class="note">Only you see these files. Click <b>Share with class</b> on a file and then <b>Post</b>, and students find it under <b>Materials</b> in this class on the student app.</p><div class="card">${files.map((f) => { const ext = (f.name.split(".").pop() || "").toLowerCase(); return `<div class="file"><div class="ft" style="background:${{ pdf: "#c6402b", ppt: "#d9822b", pptx: "#d9822b", doc: "#2f6fd6", docx: "#2f6fd6", xls: "#1f7a4a", xlsx: "#1f7a4a" }[ext] || "#646b66"}">${esc(ext.toUpperCase().slice(0, 4))}</div><div><b>${esc(f.name)}</b><div class="small mute">${bytes(f.size || 0)} · added ${fmtDate(f.added)}</div></div><div class="row"><button class="btn sm" data-act="openfile" data-id="${f.id}">Open</button><button class="btn sm" data-act="sharefile" data-id="${f.id}">Share with class</button><button class="btn sm" data-act="delfile" data-id="${f.id}">Remove</button></div></div>`; }).join("") || '<p class="empty">Keep your syllabus, slides and handouts here. They are copied into E-Pandu, so they stay with the class.</p>'}</div>`;
  }
  const qs = ofClass("questions", c.id);
  return `<div class="row between">${sub}<div class="row"><button class="btn sm" data-act="addq" data-id="${c.id}">+ Add question</button><button class="btn sm chalk" data-act="mkquiz" data-id="${c.id}" ${qs.length ? "" : "disabled"}>Make a quiz</button></div></div><div class="card">${qs.map((q, i) => `<div class="qitem"><div class="row between" style="flex-wrap:nowrap;align-items:flex-start"><b>${i + 1}. ${esc(q.text)}</b><button class="btn sm" data-act="editq" data-id="${q.id}">Edit</button></div>${q.answer ? `<div class="small mute">Answer: ${esc(q.answer)}</div>` : ""}<div class="chips"><span class="tag">${esc(q.type)}</span>${q.topic ? `<span class="tag blue">${esc(q.topic)}</span>` : ""}<span class="tag ${q.level === "Difficult" ? "bad" : q.level === "Average" ? "warn" : "ok"}">${esc(q.level)}</span></div></div>`).join("") || '<p class="empty">Save your questions here and build quizzes from them, with an answer key.</p>'}</div>`;
}

function gradingTab(c) {
  const term = S.cls.term, comps = c.terms[term].comps, tot = comps.reduce((a, cp) => a + (+cp.w || 0), 0);
  const ts = termsOf(c), pw = periodWeights(c), cur = PERIOD_SETS.findIndex((x) => x.join() === ts.join());
  const trans = c.trans?.length ? c.trans : DEFAULT_TRANS;
  return `<div class="g2"><div class="card"><div class="row between"><h2>How grades are computed</h2><div class="seg">${termsOf(c).map((t) => `<button data-term="${t}" class="${term === t ? "on" : ""}">${t}</button>`).join("")}</div></div><label style="margin-top:14px">Grading periods<select id="g_periods" data-id="${c.id}">${PERIOD_SETS.map((x, i) => `<option value="${i}" ${i === cur ? "selected" : ""}>${x.join(", ")}</option>`).join("")}</select></label>
   <p style="margin-top:12px" class="mute">Parts of the ${term.toLowerCase()} grade and their weights, the way your school does it.</p>
   <div style="display:grid;gap:12px;margin-top:18px" id="comprows">${comps.map((cp) => `<div class="row" style="flex-wrap:nowrap"><input value="${esc(cp.name)}" data-cpn="${cp.id}"><div style="position:relative;width:120px;flex:none"><input value="${cp.w}" data-cpw="${cp.id}" inputmode="numeric" style="padding-right:30px;text-align:right"><span style="position:absolute;right:12px;top:11px" class="mute">%</span></div><button class="iconbtn" data-act="delcomp" data-id="${cp.id}" title="Remove part" style="border:0;background:none;cursor:pointer;width:40px;font-size:20px;color:var(--mute)">×</button></div>`).join("")}</div>
   <div class="row between" style="margin-top:14px"><button class="btn sm" data-act="addcomp" data-id="${c.id}">+ Add a part</button><b id="wtotal" style="color:${tot === 100 ? "var(--good)" : "var(--red)"}">Total ${tot}%${tot === 100 ? " ✓" : " (should be 100%)"}</b></div>
   <div class="form" style="margin-top:22px">${ts.map((t) => `<label>${t} in the final grade (%)<input data-pw="${t}" value="${pw[t]}" inputmode="decimal"></label>`).join("")}<label>Passing percentage<input id="g_pass" value="${c.pass ?? 75}" inputmode="numeric"></label><label>Absence limit (%)<input id="g_abs" value="${c.absLimit ?? 20}" inputmode="numeric"></label></div>
   <div class="row" style="margin-top:20px"><button class="btn pri" data-act="savegrading" data-id="${c.id}">Save</button><button class="btn" data-act="copygrading" data-id="${c.id}">Use this setup in my other classes</button></div></div>
   <div class="card"><h2>Transmutation table</h2><p>Lowest percentage for each grade. Edit it to match your school.</p><div style="display:grid;gap:8px;margin-top:14px">${trans.map((t, i) => `<div class="row" style="flex-wrap:nowrap"><span class="mute" style="width:90px">From</span><div style="position:relative;flex:1"><input value="${t[0]}" data-trmin="${i}" inputmode="decimal" style="padding-right:30px"><span style="position:absolute;right:12px;top:11px" class="mute">%</span></div><span class="mute">=</span><input value="${esc(t[1])}" data-trg="${i}" style="width:100px"></div>`).join("")}</div>
   <div class="row" style="margin-top:14px"><button class="btn sm pri" data-act="savetrans" data-id="${c.id}">Save table</button><button class="btn sm" data-act="resettrans" data-id="${c.id}">Reset to the usual table</button></div></div></div>`;
}

/* ---------- Messages ---------- */
export function threads() {
  const out = [];
  for (const c of classes()) {
    if (!classShared(c.id)) continue;
    const ms = ofClass("messages", c.id);
    out.push({ key: c.id + "|", c, s: null, msgs: ms.filter((m) => !m.studentId) });
    const by = {};
    for (const m of ms.filter((m) => m.studentId)) (by[m.studentId] = by[m.studentId] || []).push(m);
    for (const [sid, list] of Object.entries(by)) out.push({ key: c.id + "|" + sid, c, s: byId("students", sid) || { first: list.find((x) => !x.fromTeacher)?.senderName || "Student", last: "" }, sid, msgs: list });
    if (S.msg.key?.startsWith(c.id + "|") && S.msg.key.split("|")[1] && !by[S.msg.key.split("|")[1]]) { const sid = S.msg.key.split("|")[1]; out.push({ key: S.msg.key, c, s: byId("students", sid), sid, msgs: [] }); }
  }
  const cleared = kv("clearedChats", {}) || {};
  for (const t of out) {
    t.msgs.sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    if (cleared[t.key]) t.msgs = t.msgs.filter((m) => (m.createdAt || "") > cleared[t.key]);
    t.last = t.msgs[t.msgs.length - 1]; t.unread = t.msgs.filter((m) => !m.read && !m.fromTeacher).length;
  }
  return out.filter((t) => t.msgs.length || !t.s || t.key === S.msg.key || !cleared[t.key]).sort((a, b) => (b.last?.createdAt || "").localeCompare(a.last?.createdAt || ""));
}
// Who wrote a message, as the teacher sees it.
export const tWho = (m, th) => (m.fromTeacher ? "You" : m.senderName || (th?.s ? `${th.s.first} ${th.s.last}` : "Student"));
function tMsg(m, th) {
  const orig = m.replyTo && byId("messages", m.replyTo);
  const quote = !m.deleted && (m.replyTo || m.replyBody) ? `<button class="quote" data-jump="${esc(m.replyTo || "")}"><b>${esc(orig ? tWho(orig, th) : m.replyName || "Message")}</b><span>${esc(orig ? (orig.deleted ? "Message deleted" : orig.body) : m.replyBody)}</span></button>` : "";
  const st = !m.fromTeacher && m.studentId ? byId("students", m.studentId) : null;
  const who = m.fromTeacher ? null : st || students(m.classId).find((x) => x.userId && x.userId === m.sender) || { first: (m.senderName || "?").split(" ")[0], last: (m.senderName || "").split(" ").slice(1).join(" ") };
  return `<div class="mrow ${m.fromTeacher ? "me" : ""} ${m.deleted ? "gone" : ""}" data-mid="${m.id}"><span class="swipe-ic">${icon("reply")}</span><div class="av mav">${m.fromTeacher ? myFace() : face(who)}</div>
    <div class="bub ${m.fromTeacher ? "me" : "them"}">${!m.fromTeacher && !th.s ? `<div class="who">${esc(m.senderName)}</div>` : ""}${m.forwarded && !m.deleted ? `<div class="fwd">${icon("forward")} Forwarded</div>` : ""}${quote}${m.deleted ? `<i class="gonetext">${m.fromTeacher ? "You deleted this message" : "This message was deleted"}</i>` : m.locked ? `<i class="gonetext">${icon("lock")} Can't be shown on this computer yet</i>` : esc(m.body)}<small>${fmtDate(m.createdAt, { month: "short", day: "numeric" })} ${fmtTime(m.createdAt)}${m.editedAt && !m.deleted ? " · edited" : ""}${m._dirty && !m.remote ? " · sending…" : ""}</small></div>
    ${m.deleted || m.locked ? "" : `<button class="dots" data-act="tmsgmenu" data-id="${m.id}" title="Message options">${icon("more")}</button>`}</div>`;
  void st;
}
// Encrypted chat: a short note when it's on, or what to do when this computer can't read or send messages yet.
export function e2eeLine() {
  if (E2EE.state === "ready") return `<p class="e2ee-note">${icon("lock")} Messages are end-to-end encrypted. Only the people in this chat can read them.</p>`;
  if (!E2EE.state) return "";
  const [title, text, btn] = E2EE.state === "recover" ? ["Unlock your messages on this computer", "Enter your 6-digit chat PIN.", "Unlock"]
    : E2EE.state === "setup" ? ["Turn on encrypted chat to send messages", "Only you and your students will be able to read your chats. Messages you write wait on this computer until then.", "Turn on"]
    : ["Encrypted chat isn't available right now", "Check your internet connection, then choose Check for new messages.", ""];
  return `<div class="e2eebar">${icon("lock")}<div><b>${title}</b><span>${text}</span></div>${btn ? `<button class="btn sm pri" data-act="e2ee">${btn}</button>` : ""}</div>`;
}
export function messages() {
  const ts = threads();
  if (!classes().length) return head("Messages", "") + empty("No classes yet", "Messages from students appear here once they join your classes on the student app.", "");
  if (!ts.find((t) => t.key === S.msg.key)) S.msg.key = ts[0]?.key;
  const th = ts.find((t) => t.key === S.msg.key);
  return head("Messages", "Private messages from students, and each class group chat.", `<button class="btn sm" data-act="sync">${icon("sync")} Check for new messages</button>`) + `<div class="card chat"><div class="threads"><div class="tsearch">${icon("search")}<input id="thq" type="search" placeholder="Search chats" autocomplete="off" value="${esc(S.msg.q || "")}"></div>${ts.filter((t) => !S.msg.q || `${t.s ? `${t.s.first} ${t.s.last}` : t.c.code + " class chat"} ${t.c.code} ${t.c.section} ${t.msgs.map((m) => m.body).join(" ")}`.toLowerCase().includes(S.msg.q.toLowerCase())).map((t) => `<div class="thread ${t.key === th?.key ? "on" : ""}" data-th="${t.key}"><div class="stu" style="--c:${t.c.color}"><div class="av">${t.s ? face(t.s) : "👥"}</div></div><div><b>${t.s ? esc(`${t.s.first} ${t.s.last}`) : esc(t.c.code + " · " + t.c.section + " class chat")}</b><small>${t.last ? esc((t.last.fromTeacher ? "You: " : t.s ? "" : (t.last.senderName || "") + ": ") + (t.last.deleted ? "Message deleted" : t.last.body)) : "No messages yet"}</small></div>${t.unread ? `<span class="badge">${t.unread}</span>` : ""}</div>`).join("")}</div>
  <div class="convo">${th ? `<div class="ch"><div><b>${th.s ? esc(`${th.s.first} ${th.s.last}`) : esc(th.c.code + " · " + th.c.section + " class chat")}</b><div class="small mute">${esc(th.c.code)} · ${esc(th.c.section)}${th.s ? "" : " · " + students(th.c.id).filter((s) => s.joined).length + " students on the app"}</div></div><div class="row"><a class="btn sm" href="#class-${th.c.id}">Open class</a><button class="dots big" data-act="tchatmenu" title="Chat options">${icon("more")}</button></div></div>
   ${e2eeLine()}<div class="msgs" id="msgs">${th.msgs.map((m) => tMsg(m, th)).join("") || '<p class="mute" style="margin:auto">No messages yet.</p>'}</div>
   <div class="composer tcomp">${S.msg.edit ? `<div class="replybar edit"><div><b>Editing your message</b></div><button class="x" data-act="cancelcompose" title="Cancel">×</button></div>` : S.msg.reply ? `<div class="replybar"><div><b>Replying to ${esc(tWho(S.msg.reply, th))}</b><span>${esc(S.msg.reply.body)}</span></div><button class="x" data-act="cancelcompose" title="Cancel reply">×</button></div>` : ""}<div class="crow"><input id="msgin" placeholder="${S.msg.edit ? "Edit your message" : "Write a message"}" autocomplete="off" value="${S.msg.edit ? esc(byId("messages", S.msg.edit)?.body || "") : ""}"><button class="btn pri" data-act="send">${S.msg.edit ? "Save" : "Send"}</button></div></div>` : ""}</div></div>
  <p class="note">E-Pandu checks for new messages every minute while you're online. Messages you write offline are sent when you reconnect.</p>`;
}

/* ---------- Schedule & tasks ---------- */
export function schedule() {
  const H0 = 7, H = 13, row = 44, pos = (t) => ((mins(t) - H0 * 60) / 60) * row;
  const today = dayName();
  const ev = classes().flatMap((c) => (c.days || []).map((d) => ({ d, s: c.start, e: c.end, c })));
  const tasks = all("tasks").sort((a, b) => (a.done - b.done) || (a.due || "9").localeCompare(b.due || "9"));
  return head("Schedule & tasks", "Your week and your to-do list.", `<button class="btn pri" data-act="addtask">+ Add task</button>`) + `
  <div class="g2"><div class="card"><h2>This week</h2><div class="scroll" style="margin-top:14px"><div class="tt" style="min-width:560px"><div class="dh"></div>${DAYS.map((d) => `<div class="dh ${d === today ? "today" : ""}">${d}</div>`).join("")}
   <div>${Array.from({ length: H }, (_, i) => `<div class="hr">${(H0 + i) % 12 || 12}${H0 + i < 12 ? "am" : "pm"}</div>`).join("")}</div>
   ${DAYS.map((d) => `<div class="col" style="height:${row * H}px">${Array.from({ length: H }, (_, i) => `<i style="top:${i * row}px"></i>`).join("")}${ev.filter((x) => x.d === d).map((x) => `<div class="blk" style="--c:${x.c.color};top:${Math.max(0, pos(x.s))}px;height:${Math.max(24, pos(x.e) - pos(x.s) - 3)}px" data-goto="class-${x.c.id}"><b>${esc(x.c.code)}</b>${esc(x.c.section)}${x.c.room ? " · " + esc(x.c.room) : ""}</div>`).join("")}</div>`).join("")}</div></div></div>
  <div class="card"><h2>Tasks</h2><p>Deadlines and reminders. E-Pandu reminds you on the day before when it's open.</p><div style="margin-top:8px">${tasks.map(taskRow).join("") || '<p class="mute" style="padding:14px 0">No tasks yet.</p>'}</div></div></div>`;
}
export function taskForm(t) {
  const x = t || { title: "", due: "", classId: "", important: false, remind: true };
  return `<h2>${t ? "Edit task" : "Add a task"}</h2><label>What<input id="t_title" value="${esc(x.title)}" placeholder="e.g. Submit midterm grades"></label><div class="form"><label>Due<input type="date" id="t_due" value="${x.due || ""}"></label><label>Class (optional)<select id="t_cls"><option value="">None</option>${classes().map((c) => `<option value="${c.id}" ${c.id === x.classId ? "selected" : ""}>${esc(c.code)} · ${esc(c.section)}</option>`).join("")}</select></label></div>
  <label class="check"><input type="checkbox" id="t_imp" ${x.important ? "checked" : ""}> Important</label><label class="check"><input type="checkbox" id="t_rem" ${x.remind ? "checked" : ""}> Remind me the day before</label>
  <div class="row"><button class="btn pri" data-act="savetask" data-id="${t?.id || ""}">${t ? "Save" : "Add task"}</button>${t ? `<button class="btn danger" data-act="deltask" data-id="${t.id}">Delete</button>` : ""}<button class="btn" data-act="close">Cancel</button></div>`;
}

/* ---------- Lessons overview ---------- */
export function lessons() {
  if (!classes().length) return head("Lessons & materials", "") + empty("No classes yet", "Add a class to keep its syllabus, files and question bank.", `<button class="btn pri" data-act="newclass">+ Add a class</button>`);
  return head("Lessons & materials", "Syllabus progress, files and question banks for each class.") + `<div class="g3">${classes().map((c) => { const w = ofClass("weeks", c.id), t = w.filter((x) => x.status === "taught").length; return `<div class="card classcard" style="--c:${c.color}" data-lgo="${c.id}"><div><div class="code">${esc(c.code)} · ${esc(c.section)}</div><h3>${esc(c.title)}</h3></div><div><div class="row between small"><span>Syllabus</span><b>${w.length ? `${t} of ${w.length} weeks` : "Not set up"}</b></div><div class="meter" style="margin-top:6px"><i style="width:${w.length ? (t / w.length) * 100 : 0}%;background:${c.color}"></i></div></div><div class="row small mute"><span>${ofClass("files", c.id).length} files</span>·<span>${ofClass("questions", c.id).length} questions</span></div></div>`; }).join("")}</div>`;
}

/* ---------- Reports ---------- */
export function reports() {
  if (!classes().length) return head("Reports", "") + empty("No classes yet", "Reports are made from your class records.", "");
  if (!byId("classes", S.rep.classId)) S.rep.classId = classes()[0].id;
  const sel = `<div class="form" style="max-width:640px"><label>Class<select id="r_cls">${classes().map((c) => `<option value="${c.id}" ${c.id === S.rep.classId ? "selected" : ""}>${esc(c.code)} · ${esc(c.section)}</option>`).join("")}</select></label><label>Grading period<select id="r_term">${[...new Set(classes().flatMap(termsOf)), "Final grade"].map((t) => `<option ${t === S.rep.term ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>`;
  return head("Reports", "Print or export, ready to submit.") + sel + `<div class="g3">${[["grades", "Grade sheet", "Each student's grade for the term, in the usual submission format.", "rep"], ["record", "Class record", "Every quiz, activity and exam, with the computed grades.", "cls"], ["attendance", "Attendance summary", "Presents, lates and absences per student, with the absence limit marked.", "att"], ["risk", "At-risk list", "Students failing or above the absence limit, for advising.", "warn"]].map((r) => `<div class="card" style="display:grid;gap:12px"><div class="kpi"><div class="ic">${icon(r[3])}</div></div><h3>${r[1]}</h3><p class="mute">${r[2]}</p><div class="row"><button class="btn sm pri" data-act="printrep" data-r="${r[0]}">${icon("print")} Print</button><button class="btn sm" data-act="exportrep" data-r="${r[0]}">Export to Excel</button></div></div>`).join("")}</div>`;
}

/* ---------- Account ---------- */
// The teacher's own photo, or their initials.
export const myFace = () => { const a = kv("account") || {}; return a.photo ? `<img src="${esc(a.photo)}" alt="">` : esc((a.name || a.email || "G").replace(/^(Prof\.|Dr\.|Ma'am|Sir|Engr\.)\s+/i, "").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()); };

// How each class is doing, for the profile page.
function classProgress() {
  const rows = classes().map((c) => {
    const st = students(c.id), sc = scoresOf(c.id), att = attOf(c.id);
    const term = [...termsOf(c)].reverse().find((t) => st.some((s) => termPct(c, t, sc[s.id]) !== null)) || termsOf(c)[0];
    const pcts = st.map((s) => termPct(c, term, sc[s.id])).filter((p) => p !== null);
    const avg = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
    const passN = pcts.filter((p) => passing(c, p)).length;
    const risk = st.filter((s) => atRisk(c, term, sc[s.id], attendanceOf(att, s.id))).length;
    const atts = st.map((s) => attendanceOf(att, s.id)).filter((a) => a.total);
    const attAvg = atts.length ? atts.reduce((n, a) => n + ((a.P + a.L + a.E) / a.total) * 100, 0) / atts.length : null;
    const asgs = ofClass("assignments", c.id).filter((a) => a.due && new Date(a.due) < new Date());
    const subs = all("submissions").filter((x) => asgs.some((a) => a.id === x.assignmentId)).length;
    const work = asgs.length && st.length ? (subs / (asgs.length * st.length)) * 100 : null;
    return { c, st: st.length, term, avg, passN, graded: pcts.length, risk, attAvg, work, onApp: st.filter((s) => s.joined).length };
  });
  const tot = (k) => rows.reduce((n, r) => n + (r[k] || 0), 0);
  const pct = (v) => (v === null ? "—" : Math.round(v) + "%");
  return `<div class="card cprog"><h2>${icon("rep")} Your classes at a glance</h2><p>Averages from your class records. The line on each bar is the passing mark.</p>
    <div class="ptiles"><div class="ptile"><b>${tot("st")}</b><span>Students</span><small>${tot("onApp")} on the student app</small></div><div class="ptile"><b>${tot("graded") ? Math.round((tot("passN") / tot("graded")) * 100) + "%" : "—"}</b><span>Passing</span><small>of students with scores</small></div><div class="ptile ${tot("risk") ? "warn" : ""}"><b>${tot("risk")}</b><span>Need attention</span><small>failing or many absences</small></div></div>
    <div class="pbars">${rows.map((r) => `<a class="pbar" href="#class-${r.c.id}" title="${esc(r.c.code)}: average ${pct(r.avg)} (${esc(r.term)})"><span class="pl"><b><i class="dot" style="background:${r.c.color}"></i>${esc(r.c.code)} · ${esc(r.c.section)}</b><small>${r.st} students · ${esc(r.term)} · attendance ${pct(r.attAvg)} · work handed in ${pct(r.work)}</small></span><span class="track"><i style="width:${r.avg === null ? 0 : Math.max(2, Math.min(100, r.avg))}%"></i><em style="left:${r.c.pass ?? 75}%"></em></span><span class="pv ${r.avg !== null && !passing(r.c, r.avg) ? "bad" : ""}">${r.avg === null ? "—" : `${transmute(r.c, r.avg)}<small>${Math.round(r.avg)}% avg${r.risk ? ` · ${r.risk} at risk` : ""}</small>`}</span></a>`).join("") || '<p class="mute">Add a class to see its progress here.</p>'}</div></div>`;
}

export function account(info) {
  const acc = kv("account") || {}, active = accountActive(acc), left = daysLeft(acc);
  const subscribed = Date.parse(acc.paidUntil) > Date.now();
  const planText = acc.complimentary ? "Complimentary" : subscribed ? `Paid through ${fmtDate(acc.paidUntil, { month: "long", day: "numeric", year: "numeric" })}` : active ? `Free trial · ${left} day${left === 1 ? "" : "s"} left` : "Basic";
  return head("Account", "Your profile, subscription, backups and the app.") + `<div class="g2"><div style="display:grid;gap:24px">
   <div class="card pcard"><div class="row" style="gap:20px;flex-wrap:nowrap"><div class="pav"><div class="av xl">${myFace()}</div><label class="camera" title="Change photo">${icon("cam")}<input type="file" accept="image/*" id="tphoto"></label></div><div><h2>${esc(acc.name || "Your profile")}</h2><p class="mute">${esc(acc.school || "")}${acc.school ? " · " : ""}${esc(acc.email || "")}</p><div class="row" style="margin-top:10px"><label class="btn sm">${icon("cam")} ${acc.photo ? "Change photo" : "Add a photo"}<input type="file" accept="image/*" id="tphoto2" hidden></label>${acc.photo ? '<button class="btn sm" data-act="trmphoto">Remove</button>' : ""}</div></div></div>
    <p class="note" style="margin-top:12px">Your name and photo show to your students on class cards, announcements and chat.</p>
    <div class="form" style="margin-top:16px"><label>Name<input id="p_name" value="${esc(acc.name || "")}" placeholder="e.g. Prof. Maria Santos"></label><label>School<input id="p_school" value="${esc(acc.school || "")}"></label></div><div class="row between" style="margin-top:16px"><span class="mute small">Signed in as ${esc(acc.email || "")}</span><div class="row"><button class="btn pri" data-act="saveprofile">Save profile</button><button class="btn" data-act="signout">Sign out</button></div></div>
    <div class="setrow"><span>Dark mode</span><button class="switch ${document.documentElement.classList.contains("dark") ? "on" : ""}" data-act="theme" role="switch" title="Dark mode"><i></i></button></div>
    <div class="setrow"><span>Password</span><button class="btn sm" data-act="tpwform">Change password</button></div></div>
   <div class="card subcard"><div class="row between"><h2>Subscription</h2><span class="tag ${active ? (acc.plan === "trial" ? "warn" : "ok") : ""}">${planText}</span></div>
    <div class="plans">
     <div class="plan ${active ? "" : "on"}"><div class="row between"><b>Basic</b>${active ? "" : '<span class="tag">Your plan</span>'}</div><div class="price">₱0</div><p>Gradebooks, attendance, lessons, schedules, reports and backups, on this computer. Always free.</p></div>
     <div class="plan ${active ? "on" : ""}"><div class="row between"><b>${icon("crown")}Student features</b>${active ? '<span class="tag ok">Your plan</span>' : ""}</div><div class="price">₱${PRICE_MONTHLY}<small>/month</small></div><p>Share classes, publish grades and materials, receive assignments, and message students.</p></div>
    </div>
    ${acc.complimentary ? "<p>Student features are included with your account at no charge.</p>" : !active && acc.trialStartedAt ? "<p>Your free trial has ended. Basic stays free, and your records are safe. Subscribe to share classes with your students again.</p>" : cardTrial(acc) ? `<p>${acc.trialCancels ? `Your subscription is cancelled. Student features stay on until ${fmtDate(acc.polarTrialEnds)}, and nothing is charged.` : `You're subscribed. Your first ₱${PRICE_MONTHLY} charge is on ${fmtDate(acc.polarTrialEnds)}, when your free trial ends, then monthly unless you cancel.`}</p>` : trialActive(acc) ? `<p>Your free trial ends on ${fmtDate(acc.trialEnds)}. No card is needed for the trial. If you subscribe now, your first payment is still on ${fmtDate(acc.trialEnds)}, so you keep every free day.</p>` : ""}
    <div class="row" style="margin-top:12px">${!acc.complimentary && !subscribed && !cardTrial(acc) ? `<button class="btn pri" data-act="subscribe">Subscribe · ₱${PRICE_MONTHLY}/month</button>` : ""}${acc.polarCustomer ? '<button class="btn" data-act="manage-billing">Manage Polar subscription</button>' : ""}<button class="btn" data-act="check-subscription">Check subscription</button></div>
    <p class="small mute">Return to E-Pandu after paying. Student features unlock when Polar confirms payment.</p>
    <details style="margin-top:14px"><summary>Pay through GCash or bank transfer</summary><p class="small mute">Ask for the account details, then send your payment reference for review.</p>
    <div class="form" style="margin-top:14px"><label>Months<select id="pay_m">${[1, 3, 6, 12].map((m) => `<option value="${m}">${m} month${m > 1 ? "s" : ""} · ₱${(m * PRICE_MONTHLY).toLocaleString()}</option>`).join("")}</select></label><label>Payment reference no.<input id="pay_ref" placeholder="e.g. 1009 876 543210"></label></div>
    <div class="row" style="margin-top:12px"><button class="btn chalk" data-act="sendpay">Send payment reference</button><button class="btn" data-act="askpay">Ask for payment details</button></div></details></div>
   <div class="card"><div class="row between"><h2>Encrypted chat</h2>${E2EE.state === "ready" ? '<span class="tag ok">On</span>' : E2EE.state ? `<button class="btn sm pri" data-act="e2ee">${E2EE.state === "recover" ? "Unlock" : "Turn on"}</button>` : '<span class="tag">Sign in to use</span>'}</div><p>Messages are encrypted on this computer before they're sent, so only you and the students in each chat can read them. Not E-Pandu, not your school.</p><p class="small mute" style="margin-top:8px">You need your 6-digit chat PIN to read your messages on another computer or after signing out.</p></div>
   <div class="card"><h2>Student app</h2><p>Students open this on their phones, sign up, and join with each class code.</p><div class="row between" style="margin-top:14px"><b style="overflow-wrap:anywhere">${esc(STUDENT_SITE)}</b><div class="row"><button class="btn sm" data-act="copysite">Copy link</button><button class="btn sm" data-act="opensite">Open</button></div></div></div>
  </div><div style="display:grid;gap:24px">
   ${classProgress()}
   <div class="card"><h2>Sync</h2><p>${SYNC.state === "ok" ? "Everything is up to date." : SYNC.state === "offline" ? "You're offline. Your work is saved on this computer." : SYNC.state === "expired" ? SYNC.error : SYNC.state === "error" ? "The last sync had a problem: " + esc(SYNC.error) : "E-Pandu syncs every minute while you're online."}</p><div class="row between" style="margin-top:14px"><span class="mute small">Last sync: ${ago(kv("lastSync"))}${SYNC.pending ? ` · ${SYNC.pending} change${SYNC.pending > 1 ? "s" : ""} waiting` : ""}</span><button class="btn sm pri" data-act="sync">${icon("sync")} Sync now</button></div></div>
   <div class="card"><h2>Backups</h2><p>A copy of your records is saved on this computer every day (the newest 30 are kept).</p><div class="list" style="margin-top:12px" id="backuplist">${(info.backups || []).slice(0, 6).map((b) => `<div class="row between" style="padding:10px 0"><span class="small">${esc(b.name)} <span class="mute">${bytes(b.size)}</span></span><button class="btn sm" data-act="restore" data-name="${esc(b.name)}">Restore</button></div>`).join("") || '<p class="mute small">No backups yet.</p>'}</div><div class="row" style="margin-top:12px"><button class="btn sm pri" data-act="backup">Back up now</button><button class="btn sm" data-act="openfolder" data-which="backups">${icon("folder")} Open folder</button></div></div>
   <div class="card"><h2>About E-Pandu</h2><p>Version ${esc(info.version || "")}. Your class records stay on this computer and work without internet. Only what you share reaches the student app.</p>
    <div class="kv" style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px 18px;margin-top:14px"><span class="mute">Developer</span><b>Fatima Reedzqha Asaad</b><span class="mute">Data folder</span><b style="overflow-wrap:anywhere;font-weight:500" class="small">${esc(info.dataFolder || "")}</b></div>
    <div class="row" style="margin-top:16px"><button class="btn sm" data-act="checkupdate">Check for updates</button><button class="btn sm chalk" data-act="feedback">Send feedback</button><button class="btn sm" data-act="privacy">Privacy policy</button></div></div>
  </div></div>`;
}

/* ---------- Search ---------- */
export function searchResults(q) {
  const t = q.trim().toLowerCase();
  if (!t) return "";
  const hits = [];
  for (const c of classes()) for (const s of students(c.id)) if (`${s.first} ${s.last} ${s.no}`.toLowerCase().includes(t)) hits.push({ c, s });
  return hits.slice(0, 8).map(({ c, s }) => `<button class="esr" data-gostu="${c.id}|${s.id}"><div class="stu" style="--c:${c.color}"><div class="av">${face(s)}</div><div><b>${name(s)}</b><small>${esc(s.no)} · ${esc(c.code)} ${esc(c.section)}</small></div></div></button>`).join("") || '<div class="mute small" style="padding:12px">No student found.</div>';
}
