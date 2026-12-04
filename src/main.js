import "@fontsource/lexend/400.css";
import "@fontsource/lexend/500.css";
import "@fontsource/lexend/600.css";
import "@fontsource/lexend/700.css";
import "./styles.css";
import { $, esc, icon, notify, fail, busy, flag, loading, openM, closeM, confirmBox, uid, val, sleep, todayISO, fmtDate, errText, hm } from "./ui.js";
import { call, load, save, saveMany, remove, all, byId, ofClass, kv, kvSet, isDesktop, openPath, openUrl, D } from "./db.js";
import { E2EE, e2eeSetup, e2eeRecover } from "./cloud.js";
import { sb, SYNC, syncNow, signIn, signUp, signOut, resetPassword, resendConfirmation, disconnectStudent, approveStudents, changePassword, accountActive, trialActive, cardTrial, daysLeft, updateProfile, sendFeedback, fileUrl, downloadTo, polarBilling, classShared, deleteSharedClass } from "./cloud.js";
import { defaultComps, DEFAULT_TRANS, TERMS, PERIOD_SETS, termsOf, lastTerm, periodWeights, termPct, transmute, compPct, finalPct, attendanceOf, atRisk, passing, snapshot } from "./grades.js";
import * as V from "./views.js";
import { S, MARK, classes, students, scoresOf, attOf } from "./views.js";
import { STUDENT_SITE, FEEDBACK_EMAIL, PRICE_MONTHLY, MAX_FILE_MB } from "./shared/config.js";

const STORE_BUILD = import.meta.env.VITE_EPANDU_STORE === "1";
const STORE_PRODUCT = import.meta.env.VITE_EPANDU_STORE_ID;

let INFO = {};
const dust = (() => { let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; let d = ""; for (let i = 0; i < 70; i++) d += `<circle cx='${(r() * 140).toFixed(1)}' cy='${(r() * 140).toFixed(1)}' r='${(r() * 1.1 + 0.3).toFixed(2)}' fill='%23fff' opacity='${(r() * 0.12 + 0.03).toFixed(2)}'/>`; return `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'>${d}</svg>")`; })();
document.documentElement.style.setProperty("--dust", dust);
document.querySelectorAll(".mark").forEach((m) => (m.innerHTML = MARK));

/* ================= rendering ================= */
let renderSeq = 0;
function route() { return location.hash.slice(1) || "today"; }
export async function render(still) {
  if (!kv("account")) return;
  const k = route();
  $("nav").innerHTML = V.nav(k);
  $("acctlink").innerHTML = `${icon("user")}<span>Account &amp; help</span>`;
  $("acctlink").classList.toggle("on", k === "account");
  const y = scrollY;
  $("page").classList.toggle("still", !!still);
  const seq = ++renderSeq;
  let html;
  if (k.startsWith("class-")) html = V.classPage(k.slice(6));
  else if (k === "account") html = V.account({ ...INFO, backups: await call("backups").catch(() => []) });
  else if (k === "messages" && !accountActive()) html = `<div class="card"><h1>Messages</h1><p>Chat with individual students or send a message to a published class.</p><button class="btn" data-act="student-messages">Student messages</button></div>`;
  else html = ({ today: V.today, classes: V.classList, messages: V.messages, schedule: V.schedule, lessons: V.lessons, reports: V.reports }[k] || V.today)();
  if (seq !== renderSeq) return;
  $("page").innerHTML = banner() + html;
  if (still) scrollTo(0, y);
  if (k === "messages" && accountActive()) { const m = $("msgs"); if (m) m.scrollTop = m.scrollHeight; markRead(); }
  paintTop();
  paintCrowns(document.body);
}
const refresh = () => render(true);

function banner() {
  const acc = kv("account");
  if (!acc) return "";
  if (!accountActive(acc)) {
    const shared = all("classes").filter((c) => !c.archived && !c.deleting && classShared(c.id)).length;
    if (!shared) return "";
    return `<div class="banner"><div><b>Your students see ${shared === 1 ? "your shared class" : `your ${shared} shared classes`} as paused</b><div class="small">They can't open announcements, grades, materials or chat until you subscribe. Nothing is deleted, and everything comes back when you do.</div></div><a class="btn sm pri" href="#account">Subscribe</a></div>`;
  }
  const left = daysLeft(acc);
  const renewalDays = Math.ceil((Date.parse(acc.polarPaidUntil) - Date.now()) / 86400000);
  if (renewalDays > 0 && renewalDays <= 7) return `<div class="banner"><div><b>Payment due in ${renewalDays} day${renewalDays === 1 ? "" : "s"}</b><div class="small">Keep your payment method current to keep shared classes online.</div></div><a class="btn sm" href="#account">Manage payment</a></div>`;
  if (trialActive(acc) && !(Date.parse(acc.paidUntil) > Date.now()) && left <= 7) return `<div class="banner"><div><b>${left} day${left === 1 ? "" : "s"} left in your free trial</b><div class="small">${!cardTrial(acc) ? "Nothing is charged. Subscribe to keep sharing classes with students. Your first payment is on the day the trial ends." : acc.trialCancels ? "Your subscription is cancelled, so nothing is charged. Basic stays available." : `Polar will charge ₱${PRICE_MONTHLY} to your saved card on ${fmtDate(acc.polarTrialEnds)}. Cancel before then to avoid the charge. If payment fails, Basic stays available and student access pauses.`}</div></div><a class="btn sm ${cardTrial(acc) ? "" : "pri"}" href="#account">${cardTrial(acc) ? "Manage subscription" : "Subscribe"}</a></div>`;
  return "";
}

function paintTop() {
  const acc = kv("account") || {};
  const b = $("sync"), st = SYNC.state;
  b.className = "sync" + (st === "syncing" ? " busy" : st === "offline" || st === "signedout" ? " off" : st === "error" || st === "expired" ? " err" : "");
  b.querySelector("span").textContent = !accountActive(acc) ? "Student sync" : st === "syncing" ? "Syncing…" : st === "offline" ? `Offline${SYNC.pending ? ` · ${SYNC.pending} waiting` : ""}` : st === "signedout" ? "Sign in to sync" : st === "expired" ? "Sync paused" : st === "error" ? "Sync problem" : SYNC.last ? `Synced ${new Date(SYNC.last).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}` : "Not synced yet";
  const t = $("trialtag");
  const left = daysLeft(acc);
  t.hidden = accountActive(acc) && !(trialActive(acc) && left !== null && !acc.paidUntil);
  if (!t.hidden) t.textContent = accountActive(acc) ? `Free trial · ${left} day${left === 1 ? "" : "s"} left` : "Basic";
  $("av").innerHTML = V.myFace();
  $("gsearchbox").innerHTML ||= `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="gs" placeholder="Search a student in any class" autocomplete="off"><div class="esres" id="gsres" hidden></div>`;
  themeBtn();
}
SYNC.listeners.add(() => { paintTop(); });

async function markRead() {
  const th = V.threads().find((t) => t.key === S.msg.key);
  const unread = th?.msgs.filter((m) => !m.read) || [];
  if (!unread.length) return;
  await saveMany("messages", unread.map((m) => ({ ...m, read: true })), { sync: false });
  $("nav").innerHTML = V.nav(route());
}

/* ================= guards ================= */
const CLASS_PAID_ACTIONS = new Set(["startmeet", "golive", "openlive", "copylive", "endlive", "tchatmenu", "msgstudent", "pub", "unpub", "attach", "post", "delpost", "openpostfile", "copyinvite", "newasg", "attachasg", "asgaddfiles", "openasgfile", "editasg", "saveasg", "delasg", "openwork", "downloadall", "sharefile"]);
const PAID_ACTIONS = new Set([...CLASS_PAID_ACTIONS, "sync", "shareclass", "confirm-shareclass", "student-messages", "approve", "approveall", "deny", "unjoin", "tmsgmenu", "treply", "cancelcompose", "tcopy", "tedit", "tdel", "tfwd", "tfwdto", "send", "copysite", "opensite"]);

function paintCrowns(root) {
  const unlocked = accountActive();
  for (const control of root.querySelectorAll("[data-act], [data-ctab], a[href='#messages']")) {
    const paidFeature = PAID_ACTIONS.has(control.dataset.act) || ["stream", "work"].includes(control.dataset.ctab) || control.getAttribute("href") === "#messages";
    const crown = control.querySelector(":scope > .paid-crown");
    if (paidFeature && !unlocked && !crown) control.insertAdjacentHTML("beforeend", `<span class="paid-crown" title="Subscription required" aria-label="Subscription required">${icon("crown")}</span>`);
    if ((!paidFeature || unlocked) && crown) crown.remove();
  }
  for (const field of root.querySelectorAll("#ptitle, #pbody, [data-chatlock], [data-subscore]")) field.disabled = !unlocked;
}

new MutationObserver(() => paintCrowns($("sheet"))).observe($("sheet"), { childList: true });

const pinFields = () => `<div class="form" style="margin-top:12px"><label>Chat PIN<input id="pin1" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="6 digits"></label><label>Type it again<input id="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="6 digits"></label></div>`;
function e2eeModal(startOver = false) {
  if (E2EE.state === "recover" && !startOver) return openM(`<h2>Unlock your messages</h2><p class="mute">Enter the 6-digit PIN you chose when you turned on encrypted chat. You only need it once on each computer.</p><div class="form" style="margin-top:12px"><label>Chat PIN<input id="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="6 digits"></label></div><div class="row between" style="margin-top:14px"><button class="linkbtn" data-act="e2eelost">Forgot your PIN?</button><button class="btn pri" data-act="e2eeunlock">Unlock</button></div>`, true);
  if (E2EE.state === "setup" || startOver) return openM(`<h2>${startOver ? "Choose a new chat PIN" : "Turn on encrypted chat"}</h2>${startOver ? '<p class="mute">Messages sent to you before now stay locked on every computer and phone. Messages already on this computer stay readable here. New messages work normally.</p>' : "<p>Your messages are encrypted on this computer before they're sent, so only you and the students in each chat can read them: not E-Pandu, not your school.</p>"}<p class="mute" style="margin-top:8px">Choose a 6-digit PIN. You need it to read your messages on another computer, or after signing out. Avoid easy ones like your birthday or 123456.</p>${pinFields()}<div class="row" style="margin-top:14px"><button class="btn pri" data-act="e2eesetup">${startOver ? "Start over with this PIN" : "Turn on encrypted chat"}</button><button class="btn" data-act="close">Later</button></div>`, true);
  return notify("err", "Encrypted chat isn't available right now", "Check your internet connection, then try again.");
}
function requireSubscription() {
  if (accountActive()) return true;
  openM(`<h2>Unlock student features</h2><p>Your free trial has ended. Subscribe to share classes, publish grades and materials, accept assignments, and message students again. It's ₱${PRICE_MONTHLY}/month, and you can cancel any time. Your gradebooks, attendance and reports stay free in Basic.</p><div class="row"><button class="btn pri" data-act="subscribe">Subscribe · ₱${PRICE_MONTHLY}/month</button><button class="btn" data-act="close">Keep using Basic</button></div>`, true);
  return false;
}

function promptShareClass(cls) {
  openM(`<h2>Share ${esc(cls.code)} with students?</h2><p>E-Pandu will sync this class roster and its student-facing content. Grades are shared when you publish them. You can then invite students with the class code.</p><div class="row"><button class="btn pri" data-act="confirm-shareclass" data-id="${esc(cls.id)}">Share class</button><button class="btn" data-act="close">Cancel</button></div>`, true);
}

function showPaidWelcome() {
  const acc = kv("account");
  if (!(Date.parse(acc?.polarPaidUntil) > Date.now() || trialActive(acc) || acc?.complimentary) || kv("paidTourSeen") === acc.userId || $("modal").classList.contains("open")) return;
  openM(`<h2>Welcome to E-Pandu</h2><p>Your student features are unlocked.</p><ol><li>Open a class and choose <b>Share with students</b>.</li><li>Copy the class invitation and approve your students.</li><li>Publish grades and materials, receive assignments, and message your class.</li></ol><button class="btn pri" data-act="paid-tour-done">Done</button>`, true);
}

SYNC.listeners.add(() => {
  if (SYNC.state === "syncing" || !kv("account")) return;
  if (Boolean($("nav").querySelector(".paid-crown")) === accountActive()) void render(true);
  showPaidWelcome();
});

/* ================= helpers for actions ================= */
const cur = () => byId("classes", route().slice(6));
const joinCode = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)]; return s; };
async function setScores(cid, fn) { const doc = byId("scores", cid) || { id: cid, classId: cid, s: {} }; fn(doc.s); await save("scores", doc, { sync: false }); }
async function setAtt(cid, fn) { const doc = byId("attendance", cid) || { id: cid, classId: cid, dates: [], m: {} }; fn(doc); await save("attendance", doc, { sync: false }); }
const afterChange = () => { if (accountActive()) setTimeout(() => syncNow(), 800); };
function exported(r, what) { notify("ok", `${what} exported`, r.path, 8000, isDesktop() ? { label: "Open the folder", run: async () => openPath(await call("folder", { which: "exports" })) } : null); }
async function pickFiles() {
  if (!isDesktop()) { notify("info", "Adding files works in the desktop app"); return []; }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: true, title: "Choose files" });
  return !r ? [] : Array.isArray(r) ? r : [r];
}
let DRAFT_FILES = [], ASG_FILES = [];
function printDoc(title, sub, bodyHtml) {
  $("printarea").innerHTML = `<h1>${esc(title)}</h1><div class="pm">${sub}</div>${bodyHtml}`;
  setTimeout(() => window.print(), 60);
}

/* ================= events ================= */
document.addEventListener("click", async (e) => {
  if (e.target === $("modal")) return closeM();
  if (!e.target.closest(".gsearch") && $("gsres")) $("gsres").hidden = true;
  const t = e.target.closest("[data-act],[data-ctab],[data-term],[data-filter],[data-mk],[data-tk],[data-ltab],[data-wk],[data-goto],[data-stud],[data-lgo],[data-th],[data-asg],[data-gostu],[data-k]");
  if (!t) return;
  const d = t.dataset;
  try {
    if (d.gostu) { const [cid, sid] = d.gostu.split("|"); $("gsres").hidden = true; $("gs").value = ""; S.cls.tab = "students"; location.hash = "class-" + cid; setTimeout(() => openM(V.studentDetail(byId("classes", cid), byId("students", sid)), true), 150); return; }
    if (d.ctab) { S.cls.tab = d.ctab; S.cls.att = "grid"; return render(true); }
    if (d.term) { S.cls.term = d.term; return render(true); }
    if (d.filter) { S.cls.filter = d.filter; return render(true); }
    if (d.ltab) { S.cls.lesson = d.ltab; return render(true); }
    if (d.asg) { S.cls.asg = d.asg; return render(true); }
    if (d.th) { S.msg.key = d.th; return render(true); }
    if (d.lgo) { S.cls.tab = "lessons"; location.hash = "class-" + d.lgo; return; }
    if (d.goto) { location.hash = d.goto; return; }
    if (d.k) { FB.kind = d.k; document.querySelectorAll("[data-k]").forEach((b) => b.classList.toggle("on", b.dataset.k === FB.kind)); return; }
    if (d.stud) { const s = byId("students", d.stud); return openM(V.studentDetail(byId("classes", s.classId), s), true); }
    if (d.mk) {
      const [sid, date] = d.mk.split("|"), c = cur(), o = ["P", "L", "A", "E"];
      await setAtt(c.id, (a) => { a.m[sid] = a.m[sid] || {}; a.m[sid][date] = o[(o.indexOf(a.m[sid][date] || "P") + 1) % 4]; });
      return render(true);
    }
    if (d.tk) { const [sid, k] = d.tk.split("|"); S.cls.taking[sid] = k; return render(true); }
    if (d.wk) { const w = byId("weeks", d.wk); await save("weeks", { ...w, status: w.status === "taught" ? "planned" : "taught" }); await render(true); return notify("ok", w.status === "taught" ? `Week ${w.week} back to planned` : `Week ${w.week} marked as taught`, w.topic); }
    if (PAID_ACTIONS.has(d.act) && !requireSubscription()) return;
    if (CLASS_PAID_ACTIONS.has(d.act)) {
      const cls = byId("classes", d.id) || cur();
      if (cls && !classShared(cls.id)) return promptShareClass(cls);
    }
    await action(d.act, t, d, e);
  } catch (x) { fail(x); }
});

async function action(act, t, d, e) {
  const c = cur();
  switch (act) {
    case "subscribe": return busy(t, "Opening Polar", async () => openUrl(await polarBilling(false, true)));
    case "manage-billing": return busy(t, "Opening Polar", async () => openUrl(await polarBilling(true)));
    case "check-subscription": return busy(t, "Checking", async () => { await syncNow(); await render(true); if (SYNC.state === "signedout") return notify("info", "Sign in again to check your subscription"); if (SYNC.state === "offline" || SYNC.state === "error") return notify("err", "Couldn't verify your subscription", SYNC.error || "Connect to the internet and try again."); showPaidWelcome(); });
    case "shareclass": return promptShareClass(byId("classes", d.id));
    case "confirm-shareclass": {
      const cls = byId("classes", d.id);
      if (!cls) return;
      await save("classes", { ...cls, cloudShared: true });
      closeM();
      await render(true);
      afterChange();
      return notify("ok", "Class selected for sharing", "It syncs when E-Pandu is online.");
    }
    case "paid-tour-done": await kvSet("paidTourSeen", kv("account")?.userId); return closeM();
    case "close": return closeM();
    case "theme": { const dk = document.documentElement.classList.toggle("dark"); try { localStorage.setItem("guro-theme", dk ? "dark" : "light"); } catch {} themeBtn(); return; }
    case "sync": {
      const before = SYNC.state;
      const got = await syncNow();
      if (SYNC.state === "ok") { notify("ok", "Everything is synced", got && (got.messages || got.submissions) ? `${got.messages ? got.messages + " new message" + (got.messages > 1 ? "s" : "") : ""}${got.messages && got.submissions ? " and " : ""}${got.submissions ? got.submissions + " new piece" + (got.submissions > 1 ? "s" : "") + " of work" : ""}.` : "Students see your latest posts and grades.", 3000); refresh(); }
      else if (SYNC.state === "offline") notify("info", "You're offline", "Keep working. Your changes are saved here and sync when you reconnect.");
      else if (SYNC.state === "signedout") notify("err", "Sign in again to sync", "Your session ended.", 6000, { label: "Sign in", run: showWelcome });
      else notify("err", "Sync problem", SYNC.error, 7000);
      void before; return;
    }

    /* ---------- classes ---------- */
    case "newclass": return openM(V.classForm(null));
    case "editclass": return openM(V.classForm(byId("classes", d.id)));
    case "saveclass": {
      const code = val("k_code"), title = val("k_title");
      if (!code) return flag("k_code", "Enter the subject code");
      if (!title) return flag("k_title", "Enter the subject title");
      const days = [...document.querySelectorAll("[name=kday]:checked")].map((x) => x.value);
      if (!days.length) return notify("err", "Choose at least one day");
      if (val("k_end") <= val("k_start")) return flag("k_end", "The class must end after it starts");
      const old = d.id ? byId("classes", d.id) : null;
      const x = { ...(old || { id: uid(), joinCode: joinCode(), cloudShared: false, terms: { Midterm: { comps: defaultComps(uid) }, Finals: { comps: defaultComps(uid) } }, midW: 50, pass: 75, absLimit: 20, trans: DEFAULT_TRANS, published: {}, pending: {}, created: new Date().toISOString() }),
        code, title, section: val("k_sec"), room: val("k_room"), days, start: val("k_start"), end: val("k_end"), termLabel: val("k_term"), color: document.querySelector("[name=kcol]:checked")?.value || V.COLORS[0] };
      await save("classes", x);
      closeM(); afterChange();
      if (!old) { S.cls.tab = "students"; location.hash = "class-" + x.id; }
      else await render(true);
      return notify("ok", old ? "Class updated" : "Class added", old ? `${code} · ${x.section}` : "Next, add your students.");
    }
    case "archiveclass": return confirmBox("Archive this class?", "It disappears from your lists and the student app, but nothing is deleted. You can bring it back from My classes.", "Archive", async () => { const x = byId("classes", d.id); await save("classes", { ...x, archived: true }); location.hash = "classes"; afterChange(); notify("ok", "Class archived", `${x.code} · ${x.section}`); });
    case "unarchive": { const x = byId("classes", d.id); if (!x || x.deleting) return; await save("classes", { ...x, archived: false }); afterChange(); await render(true); return notify("ok", "Class brought back", x.code); }
    case "prepare-class-delete": {
      const cls = byId("classes", d.id);
      if (!cls?.archived) return;
      return openM(`<h2>Before deleting ${esc(cls.code)} · ${esc(cls.section)}</h2><p>Export class reports for Excel or save a backup of your local records.</p><label>Grade report term<select id="delete_report_term">${[...termsOf(cls), "Final grade"].map((term) => `<option>${esc(term)}</option>`).join("")}</select></label><div class="row"><button class="btn" data-act="export-before-class-delete" data-id="${cls.id}">Export class reports</button><button class="btn" data-act="backup-before-class-delete">Make a backup</button></div><p class="small mute">Reports cover the whole class. A backup saves local records and file references. Copy any files you need to keep separately.</p><div class="row"><button class="btn danger" data-act="review-class-delete" data-id="${cls.id}">Continue to warning</button><button class="btn" data-act="close">Cancel</button></div>`, true);
    }
    case "export-before-class-delete": return busy(t, "Exporting", async () => {
      const cls = byId("classes", d.id);
      if (!cls?.archived) return;
      const term = val("delete_report_term");
      for (const kind of ["grades", "record", "attendance"]) await report(kind, true, { classId: cls.id, term, notifyExport: false });
      notify("ok", "Class reports exported", "Grade sheet, class record, and attendance summary are in Exports.", 8000,
        isDesktop() ? { label: "Open exports", run: async () => openPath(await call("folder", { which: "exports" })) } : null);
    });
    case "backup-before-class-delete": return busy(t, "Backing up", async () => {
      await flushScores();
      const name = await call("backup_now");
      notify("ok", "Backup saved", name);
    });
    case "review-class-delete": {
      const cls = byId("classes", d.id);
      if (!cls?.archived) return;
      return confirmBox(`Permanently delete ${cls.code} · ${cls.section}?`, "This removes the class roster, grades, attendance, lessons, and other class records. If shared, the online class, materials, submissions, and messages are also removed for students. You can’t undo this in E-Pandu. Existing exports, backups, and files on this computer are kept.", "Delete permanently", async () => {
        await flushScores();
        const deleting = { ...cls, deleting: true };
        await save("classes", deleting, { sync: false });
        try {
          await deleteSharedClass(deleting);
          await call("delete_archived_class", { id: cls.id });
          await load();
          await render(true);
          notify("ok", "Class permanently deleted", `${cls.code} · ${cls.section}`);
        } catch (error) {
          closeM();
          await render(true);
          notify("err", "Deletion paused", `${errText(error)} Use Finish deletion in Archived classes to retry.`, 9000);
        }
      }, true);
    }

    /* ---------- students ---------- */
    case "addstu": return openM(`<h2>Add a student</h2><div class="form"><label>Student no.<input id="n_no" placeholder="e.g. 2026-01234"></label><label>Last name<input id="n_last"></label><label>First name<input id="n_first"></label></div><p class="note">Students use their student number to join on the student app, so type it exactly as the school issued it.</p><div class="row"><button class="btn pri" data-act="savenewstu" data-id="${d.id}">Add</button><button class="btn" data-act="savenewstu" data-id="${d.id}" data-again="1">Add and add another</button><button class="btn" data-act="close">Cancel</button></div>`, true);
    case "savenewstu": {
      const no = val("n_no"), last = val("n_last"), first = val("n_first");
      if (!no) return flag("n_no", "Enter the student number");
      if (!last) return flag("n_last", "Enter the last name");
      if (!first) return flag("n_first", "Enter the first name");
      if (ofClass("students", d.id).some((s) => s.no.toUpperCase() === no.toUpperCase())) return flag("n_no", `${no} is already in this class`);
      await save("students", { id: uid(), classId: d.id, no, last, first, joined: false });
      afterChange();
      notify("ok", "Student added", `${first} ${last} · ${no}`, 2500);
      if (d.again) { ["n_no", "n_last", "n_first"].forEach((i) => ($(i).value = "")); $("n_no").focus(); await render(true); return; }
      closeM(); return render(true);
    }
    case "importstu": return openM(`<div class="row between"><h2>Paste a class list</h2><button class="btn sm" data-act="close">Close</button></div><p class="mute">One student per line: <b>student no., last name, first name</b>. You can copy the three columns straight from Excel.</p><textarea id="imp" style="min-height:220px;font-family:ui-monospace,monospace;font-size:14px" placeholder="2026-01234, Santos, Aira&#10;2026-01235, Reyes, Mark"></textarea><div class="row"><button class="btn pri" data-act="doimport" data-id="${d.id}">Add students</button><button class="btn" data-act="close">Cancel</button></div>`);
    case "doimport": {
      const have = new Set(ofClass("students", d.id).map((s) => s.no.toUpperCase()));
      const add = [], bad = [];
      for (const line of $("imp").value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
        const p = line.split(/\t|,|;/).map((x) => x.trim()).filter((x) => x !== "");
        if (p.length < 3) { bad.push(line); continue; }
        const [no, last, ...rest] = p;
        if (have.has(no.toUpperCase())) continue;
        have.add(no.toUpperCase());
        add.push({ id: uid(), classId: d.id, no, last, first: rest.join(" "), joined: false });
      }
      if (!add.length) return notify("err", "No new students found", bad.length ? `Check the format of: ${bad[0]}` : "Everyone in the list is already in this class.");
      await saveMany("students", add);
      closeM(); afterChange(); await render(true);
      return notify("ok", `${add.length} student${add.length > 1 ? "s" : ""} added`, bad.length ? `${bad.length} line${bad.length > 1 ? "s" : ""} skipped because they didn't have 3 parts.` : "Share the class code so they can join the student app.", 6000);
    }
    case "savestu": {
      const s = byId("students", d.id);
      if (!val("s_no") || !val("s_last") || !val("s_first")) return notify("err", "Student number and name can't be empty");
      await save("students", { ...s, no: val("s_no"), last: val("s_last"), first: val("s_first"), notes: $("s_notes").value });
      closeM(); afterChange(); await render(true);
      return notify("ok", "Saved", `${val("s_first")} ${val("s_last")}`);
    }
    case "delstu": return confirmBox("Remove this student from the class?", "Their scores and attendance in this class are removed too, and they lose access on the student app.", "Remove", async () => { const s = byId("students", d.id); await remove("students", s.id); afterChange(); await render(true); notify("ok", "Student removed", `${s.first} ${s.last}`); }, true);
    case "approve": case "approveall": {
      const ids = d.act === "approve" ? [d.id] : d.ids.split(",");
      return busy(t, "Approving", async () => {
        try { await approveStudents(ids); closeM(); await render(true); const s = byId("students", ids[0]); notify("ok", ids.length > 1 ? `${ids.length} students approved` : `${s.first} ${s.last} approved`, "They can now see this class on the student app."); } catch (x) { fail(x, "Couldn't approve"); }
      });
    }
    case "deny": { const s = byId("students", d.id); return confirmBox(`Turn away ${s.joinedEmail || "this account"}?`, `It won't get into the class as ${s.first} ${s.last}. If it was a mistake, the real student can join again with the class code and their student number.`, "Turn away", async () => { await disconnectStudent(s.id); await render(true); notify("ok", "Turned away", `${s.first} ${s.last}'s place is free again.`); }, true); }
    case "unjoin": { const s = byId("students", d.id); return confirmBox(`Disconnect ${s.first} ${s.last} from the student app?`, `The account ${s.joinedEmail || ""} loses access to this class right away: grades, work and messages. The right student can then join again with the class code and student number.`, "Disconnect", async () => { await disconnectStudent(s.id); await render(true); notify("ok", "Disconnected", `${s.first} ${s.last} can join again with the class code.`); }, true); }
    case "tmsgmenu": return openMsgMenu(d.id, t);
    case "startmeet": openM(V.meetForm(byId("classes", d.id))); document.querySelectorAll("[name=m_kind]").forEach((r) => (r.onchange = () => ($("m_url").hidden = r.value !== "own" || !r.checked))); return;
    case "golive": {
      const c = byId("classes", d.id), own = document.querySelector("[name=m_kind]:checked")?.value === "own";
      let url = own ? val("m_url") : "";
      if (own && !/^https:\/\/\S+\.\S+/.test(url)) return flag("m_url", "Paste the full meeting link, starting with https://");
      if (!own) url = `https://meet.jit.si/Guro-${(c.code || "Class").replace(/[^A-Za-z0-9]/g, "")}-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("")}`;
      const live = { ...c, liveUrl: url, liveTitle: val("m_title") || "Class meeting", liveSince: new Date().toISOString() };
      await save("classes", live);
      closeM(); await render(true);
      const name = (kv("account") || {}).name || "Teacher";
      await openUrl(own ? url : `${url}#userInfo.displayName=${encodeURIComponent(JSON.stringify(name))}&config.subject=${encodeURIComponent(JSON.stringify(live.liveTitle))}`);
      await syncNow(); await render(true);
      return notify("ok", "Meeting started", SYNC.state === "ok" ? "Students were notified and can tap Join." : "Students will be notified when you're back online.", 7000);
    }
    case "openlive": { const c = byId("classes", d.id); const name = (kv("account") || {}).name || "Teacher"; return openUrl(c.liveUrl.includes("meet.jit.si") ? `${c.liveUrl}#userInfo.displayName=${encodeURIComponent(JSON.stringify(name))}` : c.liveUrl); }
    case "copylive": await navigator.clipboard.writeText(byId("classes", d.id).liveUrl); return notify("ok", "Meeting link copied");
    case "endlive": return confirmBox("End the meeting?", "The Join button disappears for students. Close the meeting window too, or click Leave / End meeting for all there.", "End meeting", async () => { const c = byId("classes", d.id); await save("classes", { ...c, liveUrl: "", liveTitle: "", liveSince: null }); await render(true); await syncNow(); notify("ok", "Meeting ended"); });
    case "trmphoto": return busy(t, "Removing", async () => { await setMyPhoto(""); notify("ok", "Photo removed"); });
    case "tpwform": return openM(`<h2>Change your password</h2><p class="mute">Use at least 8 characters. You need internet for this.</p><label>New password<input id="np1" type="password" autocomplete="new-password"></label><label>Type it again<input id="np2" type="password" autocomplete="new-password"></label><div class="row"><button class="btn pri" data-act="tpwsave">Save new password</button><button class="btn" data-act="close">Cancel</button></div>`, true);
    case "tpwsave": { const a = $("np1").value, b2 = $("np2").value; if (a.length < 8) return flag("np1", "Use at least 8 characters"); if (a !== b2) return flag("np2", "The two passwords don't match"); return busy(t, "Saving", async () => { try { await changePassword(a); closeM(); notify("ok", "Password changed", "Use it the next time you sign in."); } catch (x) { fail(x, "Couldn't change it"); } }); }
    case "treply": closeMenus(); S.msg.reply = byId("messages", d.id); S.msg.edit = null; await render(true); return $("msgin")?.focus();
    case "cancelcompose": S.msg.reply = null; S.msg.edit = null; return render(true);
    case "tcopy": { closeMenus(); try { await navigator.clipboard.writeText(byId("messages", d.id).body); notify("ok", "Copied"); } catch { notify("err", "Couldn't copy"); } return; }
    case "tedit": { closeMenus(); S.msg.edit = d.id; S.msg.reply = null; await render(true); const i = $("msgin"); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); return; }
    case "tdel": { closeMenus(); const m = byId("messages", d.id); return confirmBox("Delete this message?", m.fromTeacher ? "It's removed for everyone in this chat. They'll see \"This message was deleted\"." : `It's removed for everyone, including ${m.senderName || "the student"}. Use this for messages that don't belong in your class.`, "Delete for everyone", async () => { if (m.remote) await save("messages", { ...m, deleted: true, body: "Message deleted" }); else await remove("messages", m.id); await render(true); await syncNow(); await render(true); notify("ok", "Message deleted"); }, true); }
    case "tfwd": {
      closeMenus();
      const m = byId("messages", d.id);
      const targets = classes().flatMap((c) => [{ key: c.id + "|", label: `${c.code} · ${c.section} class chat`, c }, ...students(c.id).filter((x) => x.joined).map((x) => ({ key: c.id + "|" + x.id, label: `${x.first} ${x.last}`, c }))]);
      return openM(`<div class="row between"><h2>Forward to…</h2><button class="btn sm" data-act="close">Close</button></div><div class="quote static"><span>${esc(m.body)}</span></div><input id="fwdq" placeholder="Search a class or student" autocomplete="off"><div class="fwdlist">${targets.map((x) => `<button class="thread" data-act="tfwdto" data-id="${m.id}" data-key="${x.key}" data-s="${esc((x.label + " " + x.c.code).toLowerCase())}"><div class="stu" style="--c:${x.c.color}"><div class="av">${x.key.endsWith("|") ? "👥" : esc(x.label.split(" ").map((w) => w[0]).join("").slice(0, 2))}</div></div><div><b>${esc(x.label)}</b><small>${esc(x.c.code)} · ${esc(x.c.title)}</small></div></button>`).join("")}</div>`, true);
    }
    case "tfwdto": {
      if (E2EE.state && E2EE.state !== "ready") return e2eeModal();
      const m = byId("messages", d.id), [cid, sid] = d.key.split("|"), acc = kv("account") || {};
      await save("messages", { id: uid(), classId: cid, studentId: sid || null, body: m.body, fromTeacher: true, senderName: acc.name || "Teacher", createdAt: new Date().toISOString(), read: true, forwarded: true });
      closeM(); S.msg.key = d.key; await render(true); await syncNow(); await render(true);
      return notify("ok", "Forwarded");
    }
    case "tchatmenu": {
      const th = V.threads().find((x) => x.key === S.msg.key); if (!th) return;
      return confirmBox("Delete this chat?", `The messages are removed from your view on this computer. ${th.s ? `${th.s.first} ${th.s.last} still sees them` : "Students still see them"}, and new messages still show here.`, "Delete chat", async () => { const c = kv("clearedChats", {}) || {}; c[S.msg.key] = new Date().toISOString(); await kvSet("clearedChats", c); await render(true); notify("ok", "Chat deleted", "Only from your view."); }, true);
    }
    case "msgstudent": { const s = byId("students", d.id); closeM(); S.msg.key = s.classId + "|" + s.id; location.hash = "messages"; return render(); }

    /* ---------- class record ---------- */
    case "additem": return openM(V.itemForm(c, null), true);
    case "edititem": { const it = c.terms[S.cls.term].comps.flatMap((cp) => cp.items).find((i) => i.id === d.id); return openM(V.itemForm(c, it), true); }
    case "saveitem": {
      const name = val("i_name"), max = parseFloat(val("i_max"));
      if (!name) return flag("i_name", "Give it a name, e.g. Quiz 3");
      if (!(max > 0)) return flag("i_max", "Enter the highest possible score");
      const terms = structuredClone(c.terms), comps = terms[S.cls.term].comps;
      if (d.id) {
        const from = comps.find((cp) => cp.items.some((i) => i.id === d.id));
        const it = from.items.find((i) => i.id === d.id);
        Object.assign(it, { name, max, date: val("i_date") });
        const to = comps.find((cp) => cp.id === val("i_comp"));
        if (to !== from) { from.items = from.items.filter((i) => i.id !== d.id); to.items.push(it); }
      } else comps.find((cp) => cp.id === val("i_comp")).items.push({ id: uid(), name, max, date: val("i_date") });
      await save("classes", { ...c, terms }, { sync: false });
      closeM(); await render(true);
      return notify("ok", d.id ? "Column updated" : `${name} added`, d.id ? name : `Out of ${max}. Type the scores in the new column.`);
    }
    case "delitem": return confirmBox("Remove this column?", "Its scores are removed from every student. This can't be undone (a backup is kept daily).", "Remove column", async () => {
      const terms = structuredClone(c.terms);
      for (const cp of terms[S.cls.term].comps) cp.items = cp.items.filter((i) => i.id !== d.id);
      await save("classes", { ...c, terms }, { sync: false });
      await setScores(c.id, (s) => { for (const v of Object.values(s)) delete v[d.id]; });
      closeM(); await render(true); notify("ok", "Column removed");
    }, true);
    case "pub": case "unpub": {
      const term = S.cls.term;
      if (act === "pub" && !students(c.id).length) return notify("err", "No students to publish to");
      await save("classes", { ...c, pending: { ...(c.pending || {}), [term]: act === "pub" ? "publish" : "hide" } }, { sync: false });
      await render(true);
      await syncNow();
      await render(true);
      if (SYNC.state === "ok") return notify("ok", act === "pub" ? `${term} grades published` : "Grades hidden from students", act === "pub" ? `${students(c.id).length} students in ${c.code} can see their own grade on the student app.` : "You can publish again any time.", 5500);
      return notify("info", act === "pub" ? "Grades will be published when you're online" : "Grades will be hidden when you're online", "E-Pandu keeps trying in the background.", 5500);
    }

    /* ---------- attendance ---------- */
    case "quickatt": S.cls.tab = "attendance"; S.cls.att = "take"; S.cls.taking = {}; S.cls.takeDate = todayISO(); if (location.hash !== "#class-" + d.id) location.hash = "class-" + d.id; else render(); return;
    case "cancelatt": S.cls.att = "grid"; return render(true);
    case "saveatt": {
      const x = byId("classes", d.id), st = students(d.id), date = S.cls.takeDate;
      await setAtt(d.id, (a) => { if (!a.dates.includes(date)) a.dates.push(date); for (const s of st) { a.m[s.id] = a.m[s.id] || {}; a.m[s.id][date] = S.cls.taking[s.id] || "P"; } });
      S.cls.att = "grid"; await render(true);
      const ab = st.filter((s) => S.cls.taking[s.id] === "A").length, la = st.filter((s) => S.cls.taking[s.id] === "L").length;
      return notify("ok", "Attendance saved", `${x.code} ${x.section}, ${fmtDate(date)}: ${st.length - ab} present${la ? ` (${la} late)` : ""}, ${ab} absent.`);
    }
    case "deldate": return confirmBox(`Remove ${fmtDate(d.date, { month: "long", day: "numeric" })}?`, "The attendance marks for that day are removed.", "Remove day", async () => { await setAtt(c.id, (a) => { a.dates = a.dates.filter((x) => x !== d.date); for (const v of Object.values(a.m)) delete v[d.date]; }); await render(true); notify("ok", "Day removed"); }, true);

    /* ---------- stream ---------- */
    case "attach": {
      for (const p of await pickFiles()) { const f = await call("import_file", { classId: d.id, path: p }); if (f.size > MAX_FILE_MB * 1048576) { notify("err", `${f.name} is too big`, `Files can be up to ${MAX_FILE_MB} MB.`); continue; } DRAFT_FILES.push(f); }
      $("pfiles").innerHTML = DRAFT_FILES.map((f) => `<span class="att-chip">📄 ${esc(f.name)}</span>`).join("");
      return;
    }
    case "post": {
      const title = val("ptitle"), body = $("pbody").value.trim();
      if (!title && !body) return flag("ptitle", "Write something first");
      await save("posts", { id: uid(), classId: d.id, title: title || "Announcement", body, files: DRAFT_FILES.map((f) => ({ name: f.name, path: f.path, size: f.size })), created: new Date().toISOString() });
      DRAFT_FILES = [];
      await render(true);
      await syncNow(); await render(true);
      return SYNC.state === "ok" ? notify("ok", "Posted to the class", "Students see it on the student app.") : notify("info", "Saved. It posts when you're online", "Students will see it after the next sync.");
    }
    case "delpost": return confirmBox("Delete this post?", "Students won't see it anymore.", "Delete", async () => { await remove("posts", d.id); afterChange(); await render(true); notify("ok", "Post deleted"); }, true);
    case "openpostfile": { const p = byId("posts", d.id), f = p.files[+d.i]; if (f.path && (await openPath(f.path).catch(() => false))) return; if (f.remote) return busy(t, "Opening", async () => openPath((await downloadTo("materials", f.remote, "files/shared", f.name)).path)); return notify("err", "That file isn't on this computer"); }
    case "copyinvite": { const x = byId("classes", d.id); const msg = `Join ${x.code} (${x.section}) on E-Pandu to see announcements, your grades and to hand in work:\n1. Open ${STUDENT_SITE}\n2. Create an account\n3. Enter the class code ${x.joinCode.slice(0, 3)}-${x.joinCode.slice(3)} and your student number`; await navigator.clipboard.writeText(msg); return notify("ok", "Invite message copied", "Paste it in your class group chat."); }

    /* ---------- assignments ---------- */
    case "newasg": ASG_FILES = []; return openM(V.asgForm(byId("classes", d.id)));
    case "attachasg": {
      for (const p of await pickFiles()) { const f = await call("import_file", { classId: d.id, path: p }); if (f.size > MAX_FILE_MB * 1048576) { notify("err", `${f.name} is too big`, `Files can be up to ${MAX_FILE_MB} MB.`); continue; } ASG_FILES.push(f); }
      $("afiles").innerHTML = ASG_FILES.map((f) => `<span class="att-chip">📄 ${esc(f.name)}</span>`).join("");
      return;
    }
    case "asgaddfiles": {
      const a = byId("assignments", d.id), add = [];
      for (const p of await pickFiles()) { const f = await call("import_file", { classId: a.classId, path: p }); if (f.size > MAX_FILE_MB * 1048576) { notify("err", `${f.name} is too big`, `Files can be up to ${MAX_FILE_MB} MB.`); continue; } add.push({ name: f.name, path: f.path, size: f.size }); }
      if (!add.length) return;
      await save("assignments", { ...a, files: [...(a.files || []), ...add] });
      await render(true); await syncNow(); await render(true);
      return notify("ok", `${add.length} file${add.length > 1 ? "s" : ""} attached`, SYNC.state === "ok" ? "Students can download them with the assignment." : "Students will see them after the next sync.");
    }
    case "openasgfile": { const a = byId("assignments", d.id), f = a.files[+d.i]; return busy(t, "Opening", async () => (f.path ? openPath(f.path) : openPath((await downloadTo("materials", f.remote, "files/shared", f.name)).path))); }
    case "saveasg": {
      const title = val("a_title"), max = parseFloat(val("a_max"));
      if (!title) return flag("a_title", "Give the assignment a title");
      if (!(max > 0)) return flag("a_max", "Enter the highest possible score");
      const x = byId("classes", d.id), term = val("a_term"), compName = val("a_comp"), id = uid();
      let itemId = null;
      if (compName) {
        const terms = structuredClone(x.terms);
        const cp = terms[term].comps.find((k) => k.name === compName) || terms[term].comps[0];
        itemId = uid();
        cp.items.push({ id: itemId, name: title.length > 14 ? title.split(":")[0].slice(0, 14) : title, max, date: todayISO(), assignmentId: id });
        await save("classes", { ...x, terms }, { sync: false });
      }
      await save("assignments", { id, classId: d.id, title, instructions: $("a_ins").value.trim(), due: val("a_due") || null, max, term, itemId, files: ASG_FILES.map((f) => ({ name: f.name, path: f.path, size: f.size })), created: new Date().toISOString() });
      ASG_FILES = [];
      S.cls.asg = id; closeM(); await render(true);
      await syncNow(); await render(true);
      return notify("ok", "Assignment created", SYNC.state === "ok" ? "Students can now hand in their work on the student app." : "Students will see it after the next sync.");
    }
    case "delasg": return confirmBox("Delete this assignment?", "Students won't see it anymore. Scores already in the class record stay.", "Delete", async () => { await remove("assignments", d.id); afterChange(); await render(true); notify("ok", "Assignment deleted"); }, true);
    case "openwork": { const x = byId("submissions", d.id), f = x.files[+d.i]; if (!x.seen) await save("submissions", { ...x, seen: true }, { sync: false }); return busy(t, "Opening", async () => { const r = await downloadTo("work", f.path, `files/work/${x.assignmentId}`, `${(byId("students", x.studentId)?.last || "student").replace(/\W+/g, "")}-${f.name}`); await openPath(r.path); }); }
    case "downloadall": return busy(t, "Downloading", async () => {
      const a = byId("assignments", d.id), subs = all("submissions").filter((x) => x.assignmentId === d.id);
      let n = 0;
      for (const x of subs) { const s = byId("students", x.studentId); for (const f of x.files || []) { await downloadTo("work", f.path, `files/${a.classId}/work-${a.id.slice(0, 8)}`, `${s ? s.last + "_" + s.first : "student"} - ${f.name}`); n++; } }
      notify("ok", `${n} file${n === 1 ? "" : "s"} downloaded`, "They are in E-Pandu's files folder.", 6000, { label: "Open the folder", run: async () => openPath(await call("folder", { which: "files" })) });
    });

    /* ---------- lessons ---------- */
    case "addweek": case "editweek": {
      const w = act === "editweek" ? byId("weeks", d.id) : { week: ofClass("weeks", d.id).length + 1, topic: "", notes: "", status: "planned" };
      return openM(`<h2>${act === "editweek" ? "Edit week" : "Add a week"}</h2><div class="form"><label>Week<input id="w_no" value="${w.week}" inputmode="numeric"></label></div><label>Topic<input id="w_topic" value="${esc(w.topic)}"></label><label>Notes<textarea id="w_notes" style="min-height:80px">${esc(w.notes || "")}</textarea></label><div class="row"><button class="btn pri" data-act="saveweek" data-id="${act === "editweek" ? w.id : ""}" data-cls="${act === "editweek" ? w.classId : d.id}">Save</button>${act === "editweek" ? `<button class="btn danger" data-act="delweek" data-id="${w.id}">Delete</button>` : ""}<button class="btn" data-act="close">Cancel</button></div>`, true);
    }
    case "saveweek": { if (!val("w_topic")) return flag("w_topic", "Write the topic"); const w = d.id ? byId("weeks", d.id) : { id: uid(), classId: d.cls, status: "planned" }; await save("weeks", { ...w, week: +val("w_no") || 1, topic: val("w_topic"), notes: $("w_notes").value.trim() }); closeM(); await render(true); return notify("ok", "Week saved", val("w_topic")); }
    case "delweek": await remove("weeks", d.id); closeM(); await render(true); return notify("ok", "Week deleted");
    case "addfiles": { const ps = await pickFiles(); for (const p of ps) { const f = await call("import_file", { classId: d.id, path: p }); await save("files", { id: uid(), classId: d.id, name: f.name, path: f.path, size: f.size, added: new Date().toISOString() }); } if (ps.length) { await render(true); notify("ok", `${ps.length} file${ps.length > 1 ? "s" : ""} added`, "Copied into E-Pandu."); } return; }
    case "openfile": { const f = byId("files", d.id); if (!(await openPath(f.path).catch((x) => { fail(x); return true; }))) notify("info", "Opening files works in the desktop app"); return; }
    case "delfile": return confirmBox("Remove this file from E-Pandu?", "Your original file stays wherever it was.", "Remove", async () => { await remove("files", d.id); await render(true); notify("ok", "File removed"); }, true);
    case "sharefile": { const f = byId("files", d.id); if (f.size > MAX_FILE_MB * 1048576) return notify("err", `${f.name} is too big to share`, `Files can be up to ${MAX_FILE_MB} MB.`); S.cls.tab = "stream"; await render(true); DRAFT_FILES = [{ name: f.name, path: f.path, size: f.size }]; $("pfiles").innerHTML = `<span class="att-chip">📄 ${esc(f.name)}</span>`; $("ptitle").value = f.name.replace(/\.[^.]+$/, ""); $("pbody").focus(); return notify("info", "Write a short note, then press Post"); }
    case "addq": case "editq": {
      const q = act === "editq" ? byId("questions", d.id) : { text: "", type: "Multiple choice", answer: "", topic: "", level: "Easy" };
      return openM(`<h2>${act === "editq" ? "Edit question" : "Add a question"}</h2><label>Question<textarea id="q_text" style="min-height:90px">${esc(q.text)}</textarea></label><div class="form"><label>Type<select id="q_type">${["Multiple choice", "True or false", "Identification", "Essay", "Problem"].map((x) => `<option ${x === q.type ? "selected" : ""}>${x}</option>`).join("")}</select></label><label>Difficulty<select id="q_lv">${["Easy", "Average", "Difficult"].map((x) => `<option ${x === q.level ? "selected" : ""}>${x}</option>`).join("")}</select></label><label>Topic<input id="q_topic" value="${esc(q.topic)}"></label></div><label>Answer (for the answer key)<input id="q_ans" value="${esc(q.answer)}"></label><div class="row"><button class="btn pri" data-act="saveq" data-id="${act === "editq" ? q.id : ""}" data-cls="${act === "editq" ? q.classId : d.id}">Save</button>${act === "editq" ? `<button class="btn danger" data-act="delq" data-id="${q.id}">Delete</button>` : ""}<button class="btn" data-act="close">Cancel</button></div>`, true);
    }
    case "saveq": { if (!$("q_text").value.trim()) return flag("q_text", "Write the question"); const q = d.id ? byId("questions", d.id) : { id: uid(), classId: d.cls }; await save("questions", { ...q, text: $("q_text").value.trim(), type: val("q_type"), level: val("q_lv"), topic: val("q_topic"), answer: val("q_ans") }); closeM(); await render(true); return notify("ok", "Question saved"); }
    case "delq": await remove("questions", d.id); closeM(); await render(true); return notify("ok", "Question deleted");
    case "mkquiz": { const qs = ofClass("questions", d.id), topics = [...new Set(qs.map((q) => q.topic).filter(Boolean))]; return openM(`<div class="row between"><h2>Make a quiz</h2><button class="btn sm" data-act="close">Close</button></div><div class="form"><label>Title<input id="z_title" value="Quiz"></label><label>Topic<select id="z_topic"><option value="">All topics</option>${topics.map((x) => `<option>${esc(x)}</option>`).join("")}</select></label><label>Number of items<input id="z_n" value="${qs.length}" inputmode="numeric"></label><label>Order<select id="z_ord"><option>Shuffle</option><option>As listed</option></select></label></div><label class="check"><input type="checkbox" id="z_key" checked> Add an answer key on a separate page</label><div class="row"><button class="btn pri" data-act="printquiz" data-id="${d.id}">${icon("print")} Print quiz</button></div>`); }
    case "printquiz": {
      const x = byId("classes", d.id);
      let qs = ofClass("questions", d.id).filter((q) => !val("z_topic") || q.topic === val("z_topic"));
      if (val("z_ord") === "Shuffle") qs = qs.map((q) => [Math.random(), q]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
      qs = qs.slice(0, Math.max(1, +val("z_n") || qs.length));
      const key = $("z_key").checked;
      closeM();
      printDoc(val("z_title") || "Quiz", `${esc(x.code)} · ${esc(x.title)} · Name: ____________________ Score: ______`, `<ol style="line-height:2">${qs.map((q) => `<li>${esc(q.text)}${q.type === "Essay" || q.type === "Problem" ? "<br><br><br>" : ""}</li>`).join("")}</ol>${key ? `<div style="page-break-before:always"><h1>Answer key</h1><ol>${qs.map((q) => `<li>${esc(q.answer || "—")}</li>`).join("")}</ol></div>` : ""}`);
      return;
    }

    /* ---------- grading setup ---------- */
    case "addcomp": { const terms = structuredClone(c.terms); terms[S.cls.term].comps.push({ id: uid(), name: "New part", w: 0, items: [] }); await save("classes", { ...c, terms }, { sync: false }); return render(true); }
    case "delcomp": { const cp = c.terms[S.cls.term].comps.find((x) => x.id === d.id); if (cp.items.length) return notify("err", `${cp.name} has ${cp.items.length} column${cp.items.length > 1 ? "s" : ""}`, "Remove its columns in the class record first."); const terms = structuredClone(c.terms); terms[S.cls.term].comps = terms[S.cls.term].comps.filter((x) => x.id !== d.id); await save("classes", { ...c, terms }, { sync: false }); return render(true); }
    case "savegrading": case "copygrading": {
      const terms = structuredClone(c.terms);
      for (const cp of terms[S.cls.term].comps) { cp.name = document.querySelector(`[data-cpn="${cp.id}"]`).value.trim() || cp.name; cp.w = parseFloat(document.querySelector(`[data-cpw="${cp.id}"]`).value) || 0; }
      const tot = terms[S.cls.term].comps.reduce((a, cp) => a + cp.w, 0);
      if (Math.abs(tot - 100) > 0.01) return notify("err", `The weights add up to ${tot}%`, "Make them add up to 100%.");
      const pass = parseFloat(val("g_pass")), absLimit = parseFloat(val("g_abs"));
      const pw = Object.fromEntries([...document.querySelectorAll("[data-pw]")].map((i) => [i.dataset.pw, parseFloat(i.value) || 0]));
      const pwTot = Object.values(pw).reduce((a, b) => a + b, 0);
      if (Math.abs(pwTot - 100) > 0.01) return notify("err", `The grading periods add up to ${pwTot}%`, "Make their weights in the final grade add up to 100%.");
      const midW = pw.Midterm ?? c.midW ?? 50;
      if (!(pass > 0 && pass <= 100)) return flag("g_pass", "Passing percentage must be from 1 to 100");
      const x = { ...c, terms, midW, pw, pass, absLimit: absLimit >= 0 ? absLimit : 20 };
      await save("classes", x, { sync: false });
      if (act === "copygrading") {
        for (const o of classes().filter((k) => k.id !== c.id)) {
          const t2 = structuredClone(o.terms);
          for (const term of termsOf(x)) { if (!t2[term]) t2[term] = { comps: [] }; const mine = x.terms[term].comps; t2[term].comps = mine.map((cp) => { const ex = t2[term].comps.find((k) => k.name === cp.name); return { id: ex?.id || uid(), name: cp.name, w: cp.w, items: ex?.items || [] }; }); for (const ex of o.terms[term].comps) if (ex.items.length && !t2[term].comps.some((k) => k.id === ex.id)) t2[term].comps.push({ ...ex, w: 0 }); }
          await save("classes", { ...o, terms: t2, periods: termsOf(x), pw, midW, pass, absLimit: x.absLimit, trans: x.trans }, { sync: false });
        }
      }
      await render(true);
      return notify("ok", act === "copygrading" ? "Setup copied to all your classes" : "Grading setup saved", "Grades were recomputed.");
    }
    case "savetrans": case "resettrans": {
      let trans = DEFAULT_TRANS;
      if (act === "savetrans") {
        trans = [...document.querySelectorAll("[data-trmin]")].map((el) => [parseFloat(el.value), document.querySelector(`[data-trg="${el.dataset.trmin}"]`).value.trim()]);
        if (trans.some((r) => isNaN(r[0]) || !r[1])) return notify("err", "Fill in every row of the table");
        trans.sort((a, b) => b[0] - a[0]);
      }
      await save("classes", { ...c, trans }, { sync: false });
      await render(true);
      return notify("ok", act === "savetrans" ? "Transmutation table saved" : "Table reset", "Grades were recomputed.");
    }

    /* ---------- messages ---------- */
    case "send": {
      const body = val("msgin");
      if (!body) return;
      if (E2EE.state && E2EE.state !== "ready") return e2eeModal();
      if (body.length > 4000) return notify("err", "That message is too long", "Keep it under 4,000 characters, or send it in parts.");
      if (S.msg.edit) {
        const m = byId("messages", S.msg.edit); S.msg.edit = null;
        if (m && m.body !== body) await save("messages", { ...m, body, editedAt: new Date().toISOString(), editPending: !!m.remote });
        await render(true); await syncNow(); await render(true);
        return notify("ok", "Message edited");
      }
      const [cid, sid] = S.msg.key.split("|");
      const acc = kv("account") || {};
      const rp = S.msg.reply; S.msg.reply = null;
      await save("messages", { id: uid(), classId: cid, studentId: sid || null, body, fromTeacher: true, senderName: acc.name || "Teacher", createdAt: new Date().toISOString(), read: true, replyTo: rp?.id || null, replyName: rp ? rp.senderName || "" : "", replyBody: rp ? rp.body.slice(0, 200) : "" });
      await render(true);
      $("msgin")?.focus();
      await syncNow(); await render(true); $("msgin")?.focus();
      if (SYNC.state !== "ok") notify("info", "Message saved", "It's sent when you're back online.", 3000);
      return;
    }

    /* ---------- encrypted chat ---------- */
    case "e2ee": return e2eeModal();
    case "e2eesetup": {
      const a = val("pin1"), b = val("pin2");
      if (!/^\d{6}$/.test(a)) return flag("pin1", "Use exactly 6 digits for your PIN");
      if (a !== b) return flag("pin2", "The two PINs don't match");
      if (/^(\d)\1{5}$/.test(a) || "0123456789".includes(a) || "9876543210".includes(a)) return flag("pin1", "Choose a harder PIN: avoid repeated or consecutive digits like 111111 or 123456");
      return busy(t, "Turning on", async () => {
        await e2eeSetup(a); closeM(); await syncNow(); await render(true);
        notify("ok", "Encrypted chat is on", "Remember your PIN. You need it on another computer or after signing out.");
      });
    }
    case "e2eeunlock": return busy(t, "Unlocking", async () => {
      await e2eeRecover(val("pin")); closeM(); await syncNow(); await render(true); notify("ok", "Messages unlocked");
    });
    case "e2eelost": return e2eeModal(true);

    /* ---------- tasks ---------- */
    case "addtask": return openM(V.taskForm(null), true);
    case "edittask": return openM(V.taskForm(byId("tasks", d.id)), true);
    case "savetask": { if (!val("t_title")) return flag("t_title", "Write the task"); const x = d.id ? byId("tasks", d.id) : { id: uid(), done: false }; await save("tasks", { ...x, title: val("t_title"), due: val("t_due") || null, classId: val("t_cls") || null, important: $("t_imp").checked, remind: $("t_rem").checked }); closeM(); await render(true); return notify("ok", d.id ? "Task updated" : "Task added", val("t_title")); }
    case "deltask": await remove("tasks", d.id); closeM(); await render(true); return notify("ok", "Task deleted");

    /* ---------- reports ---------- */
    case "printrep": case "exportrep": return report(d.r, act === "exportrep");

    /* ---------- account ---------- */
    case "saveprofile": return busy(t, "Saving", async () => { if (!val("p_name")) return flag("p_name", "Enter your name"); await updateProfile(val("p_name"), val("p_school")); await render(true); notify("ok", "Profile saved", "Students see your name on the student app."); });
    case "signout": return confirmBox("Sign out of E-Pandu?", "Your records stay on this computer. You need internet to sign in again.", "Sign out", async () => { await signOut(); showWelcome(); notify("info", "Signed out", "See you again!"); });
    case "sendpay": { const ref = val("pay_ref"); if (!ref) return flag("pay_ref", "Enter the payment reference number"); return busy(t, "Sending", async () => { await sendFeedback("Payment", `Payment for ${val("pay_m")} month(s), ₱${(+val("pay_m") * PRICE_MONTHLY).toLocaleString()}. Reference: ${ref}`, `E-Pandu ${INFO.version}`); $("pay_ref").value = ""; notify("ok", "Payment reference sent", "Your subscription is turned on once it's checked, usually within the day.", 7000); }); }
    case "askpay": return busy(t, "Sending", async () => { await sendFeedback("Payment", "Please send me the GCash or bank details for the E-Pandu subscription.", `E-Pandu ${INFO.version}`); notify("ok", "Request sent", `The E-Pandu team will email ${kv("account")?.email || "you"} with the payment details.`, 7000); });
    case "copysite": await navigator.clipboard.writeText(STUDENT_SITE); return notify("ok", "Link copied", STUDENT_SITE);
    case "opensite": return openUrl(STUDENT_SITE);
    case "backup": return busy(t, "Backing up", async () => { const n = await call("backup_now"); await render(true); notify("ok", "Backup saved", n); });
    case "restore": return confirmBox(`Restore ${d.name}?`, "Your records go back to how they were in that backup. What you have now is saved as a new backup first.", "Restore", async () => { const r = await call("restore", { name: d.name }); await load(); await render(true); notify("ok", "Backup restored", `Your previous records were kept as ${r.savedAs}.`, 7000); }, true);
    case "openfolder": { const p = await call("folder", { which: d.which }); if (!(await openPath(p).catch(() => false))) notify("info", "Folder location", p, 7000); return; }
    case "checkupdate": return busy(t, "Checking", () => checkUpdate(false));
    case "privacy": return openUrl(new URL("/privacy.html", STUDENT_SITE).href);
    case "update": return showUpdate();
    case "install": return installUpdate(t);
    case "feedback": return feedbackForm();
    case "sendfeedback": return busy(t, "Sending", async () => { const m = $("fbmsg").value.trim(); if (!m) return flag("fbmsg", "Write your message first"); try { await sendFeedback(FB.kind, m, `E-Pandu ${INFO.version}`); closeM(); notify("ok", "Feedback sent. Thank you!", "The developer reads every message."); } catch { await openUrl(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(FEEDBACK_EMAIL)}&su=${encodeURIComponent("E-Pandu feedback: " + FB.kind)}&body=${encodeURIComponent(m)}`); closeM(); notify("info", "Your message is ready in Gmail", "You seem to be offline from E-Pandu's service, so a Gmail window opened instead. Press Send there."); } });
  }
}

/* ---------- reports ---------- */
function report(kind, toCsv, { classId = S.rep.classId, term = S.rep.term, notifyExport = true } = {}) {
  const c = byId("classes", classId), sc = scoresOf(c.id), att = attOf(c.id), st = students(c.id);
  const pctOf = (s) => (term === "Final grade" ? finalPct(c, sc[s.id] || {}) : termPct(c, term, sc[s.id] || {}));
  const title = { grades: "Grade sheet", record: "Class record", attendance: "Attendance summary", risk: "At-risk students" }[kind];
  const sub = `${esc(c.code)} · ${esc(c.title)} · ${esc(c.section)} · ${esc(c.termLabel || "")}${kind !== "attendance" ? " · " + term : ""} · ${esc(kv("account")?.name || "")}`;
  let head = [], rows = [];
  if (kind === "grades") { head = ["#", "Student no.", "Name", "Percentage", "Grade", "Remarks"]; rows = st.map((s, i) => { const p = pctOf(s); return [i + 1, s.no, `${s.last}, ${s.first}`, p === null ? "" : p.toFixed(2), transmute(c, p), p === null ? "Incomplete" : passing(c, p) ? "Passed" : "Failed"]; }); }
  if (kind === "record") { const t = term === "Final grade" ? lastTerm(c) : termsOf(c).includes(term) ? term : termsOf(c)[0]; const items = c.terms[t].comps.flatMap((cp) => cp.items.map((it) => ({ it, cp }))); head = ["Student no.", "Name", ...items.map(({ it }) => `${it.name} /${it.max}`), ...c.terms[t].comps.map((cp) => `${cp.name} %`), "%", "Grade"]; rows = st.map((s) => { const ss = sc[s.id] || {}, p = termPct(c, t, ss); return [s.no, `${s.last}, ${s.first}`, ...items.map(({ it }) => ss[it.id] ?? ""), ...c.terms[t].comps.map((cp) => { const v = compPct(cp, ss); return v === null ? "" : v.toFixed(1); }), p === null ? "" : p.toFixed(2), transmute(c, p)]; }); }
  if (kind === "attendance") { head = ["Student no.", "Name", "Present", "Late", "Absent", "Excused", "Absent %"]; rows = st.map((s) => { const a = attendanceOf(att, s.id); return [s.no, `${s.last}, ${s.first}`, a.P, a.L, a.A, a.E, a.absentPct.toFixed(0) + "%"]; }); }
  if (kind === "risk") { head = ["Student no.", "Name", "Midterm %", "Grade", "Absences", "Reason"]; rows = st.filter((s) => atRisk(c, "Midterm", sc[s.id], attendanceOf(att, s.id))).map((s) => { const p = termPct(c, "Midterm", sc[s.id]), a = attendanceOf(att, s.id); return [s.no, `${s.last}, ${s.first}`, p === null ? "" : p.toFixed(1), transmute(c, p), `${a.A} of ${a.total}`, [p !== null && !passing(c, p) ? "Failing" : "", a.absentPct > (c.absLimit ?? 20) ? "Absences" : ""].filter(Boolean).join(", ")]; }); }
  if (toCsv) {
    const cell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const text = [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
    return call("write_export", { name: `${title} - ${c.code} ${c.section} - ${term}.csv`.replace(/[\\/:*?"<>|]/g, "_"), text }).then((r) => { if (notifyExport) exported(r, title); });
  }
  printDoc(title, sub, `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</table><p style="margin-top:28pt">______________________________<br>${esc(kv("account")?.name || "Instructor")}<br>Instructor</p>`);
  notify("info", "Opening the print window", "Choose your printer, or Save as PDF.", 2500);
}

/* ---------- inputs ---------- */
let scoreTimer = 0, pendingScores = {};
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "gs") { const box = $("gsres"); box.innerHTML = V.searchResults(t.value); box.hidden = !t.value.trim(); return; }
  if (t.dataset.sc) {
    const [sid, iid] = t.dataset.sc.split("|"), c = cur(), max = +t.dataset.max;
    let v = t.value.replace(/[^\d.]/g, "");
    if (v !== "" && +v > max) { v = String(max); t.value = v; notify("err", "Score is above the maximum", `This item is out of ${max}.`, 2500); }
    t.classList.toggle("empty", v === ""); t.classList.toggle("low", v !== "" && +v / max < 0.6);
    const doc = byId("scores", c.id) || { id: c.id, classId: c.id, s: {} };
    if (!byId("scores", c.id)) { (D.docs.scores = D.docs.scores || []).push(doc); }
    doc.s[sid] = doc.s[sid] || {};
    if (v === "") delete doc.s[sid][iid]; else doc.s[sid][iid] = +v;
    recalc(c, sid);
    pendingScores[c.id] = doc;
    clearTimeout(scoreTimer);
    scoreTimer = setTimeout(flushScores, 500);
  }
});
async function flushScores() { const docs = Object.values(pendingScores); pendingScores = {}; for (const doc of docs) await save("scores", doc, { sync: false }); }
function recalc(c, sid) {
  const term = S.cls.term, ss = scoresOf(c.id)[sid] || {};
  for (const cp of c.terms[term].comps) { const el = document.querySelector(`[data-cp="${sid}|${cp.id}"]`); if (el) { const p = compPct(cp, ss); el.textContent = p === null ? "—" : p.toFixed(0); } }
  const tp = termPct(c, term, ss);
  const a = document.querySelector(`[data-tp="${sid}"]`), g = document.querySelector(`[data-tg="${sid}"]`);
  if (a) a.textContent = tp === null ? "—" : tp.toFixed(1);
  if (g) { g.textContent = transmute(c, tp); g.style.color = tp !== null && !passing(c, tp) ? "var(--red)" : ""; }
  if (term === lastTerm(c)) { const fp = finalPct(c, ss); const x = document.querySelector(`[data-fp="${sid}"]`), y = document.querySelector(`[data-fg="${sid}"]`); if (x) x.textContent = fp === null ? "—" : fp.toFixed(1); if (y) y.textContent = transmute(c, fp); }
}
document.addEventListener("change", async (e) => {
  const t = e.target;
  try {
    if (t.id === "g_periods") {
      const c = byId("classes", t.dataset.id), periods = PERIOD_SETS[+t.value], terms = structuredClone(c.terms);
      const base = terms[termsOf(c)[0]]?.comps || defaultComps(uid);
      for (const p of periods) if (!terms[p]) terms[p] = { comps: base.map((cp) => ({ id: uid(), name: cp.name, w: cp.w, items: [] })) };
      const eq = Math.round((100 / periods.length) * 100) / 100, pw = Object.fromEntries(periods.map((p, i) => [p, i === periods.length - 1 ? Math.round((100 - eq * (periods.length - 1)) * 100) / 100 : eq]));
      await save("classes", { ...c, periods, terms, pw }, { sync: false });
      if (!periods.includes(S.cls.term)) S.cls.term = periods.includes("Midterm") ? "Midterm" : periods[0];
      await render(true);
      return notify("ok", "Grading periods changed", `${periods.join(", ")}. Set how much each counts in the final grade, then press Save.`, 6000);
    }
    if (t.dataset.task) { const x = byId("tasks", t.dataset.task); await save("tasks", { ...x, done: t.checked }); await render(true); return notify(t.checked ? "ok" : "info", t.checked ? "Task done" : "Task reopened", x.title, 2500); }
    if (t.dataset.chatlock) { if (!requireSubscription()) { t.checked = !t.checked; return; } const x = byId("classes", t.dataset.chatlock); if (!classShared(x.id)) { t.checked = !t.checked; return promptShareClass(x); } await save("classes", { ...x, chatLocked: t.checked }); afterChange(); return notify("ok", t.checked ? "Only you can post in the class chat" : "Students can post in the class chat"); }
    if (t.dataset.subscore) {
      if (!requireSubscription()) return render(true);
      const x = byId("submissions", t.dataset.subscore), a = byId("assignments", x.assignmentId);
      const v = t.value.trim() === "" ? null : parseFloat(t.value);
      if (v !== null && (isNaN(v) || v < 0 || v > a.max)) { t.classList.add("bad"); return notify("err", `Enter a score from 0 to ${a.max}`); }
      t.classList.remove("bad");
      await save("submissions", { ...x, score: v, seen: true });
      if (a.itemId) await setScores(a.classId, (s) => { s[x.studentId] = s[x.studentId] || {}; if (v === null) delete s[x.studentId][a.itemId]; else s[x.studentId][a.itemId] = v; });
      afterChange();
      const s = byId("students", x.studentId);
      return notify("ok", "Score saved", `${s ? s.first + " " + s.last : "Student"}: ${v ?? "cleared"}${v !== null ? " / " + a.max : ""}`, 2200);
    }
    if (t.dataset.cpw !== undefined) { const tot = [...document.querySelectorAll("[data-cpw]")].reduce((a, el) => a + (parseFloat(el.value) || 0), 0); const w = $("wtotal"); w.textContent = `Total ${tot}%${tot === 100 ? " ✓" : " (should be 100%)"}`; w.style.color = tot === 100 ? "var(--good)" : "var(--red)"; }
    if (t.id === "takedate") { S.cls.takeDate = t.value || todayISO(); S.cls.taking = {}; return render(true); }
    if (t.id === "r_cls") { S.rep.classId = t.value; return; }
    if (t.id === "r_term") { S.rep.term = t.value; return; }
  } catch (x) { fail(x); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeM(); if ($("gsres")) $("gsres").hidden = true; }
  const t = e.target;
  if (t.id === "msgin" && e.key === "Enter") { e.preventDefault(); document.querySelector("[data-act=send]")?.click(); }
  if (t.dataset?.sc && (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    const col = [...document.querySelectorAll(`[data-sc$="|${t.dataset.sc.split("|")[1]}"]`)];
    const n = col[col.indexOf(t) + (e.key === "ArrowUp" ? -1 : 1)];
    if (n) { n.focus(); n.select(); }
  }
  if (t.id === "gs" && e.key === "Enter") { e.preventDefault(); document.querySelector("#gsres [data-gostu]")?.click(); }
});
addEventListener("hashchange", () => { if (!route().startsWith("class-")) { S.cls.att = "grid"; } loading(); render(); });

/* ================= feedback ================= */
const FB = { kind: "Idea" };
function feedbackForm() {
  openM(`<div class="row between"><h2>Send feedback</h2><button class="btn sm" data-act="close">Close</button></div><p class="mute">Ideas, problems or praise. Every message is read by the developer.</p>
  <div class="seg">${["Idea", "Problem", "Praise", "Other"].map((k) => `<button data-k="${k}" class="${k === FB.kind ? "on" : ""}">${k}</button>`).join("")}</div>
  <label>Message<textarea id="fbmsg" placeholder="Tell us what you think."></textarea></label><p class="note">Your email is attached so the developer can reply. No student records are sent.</p>
  <div class="row"><button class="btn pri" data-act="sendfeedback">Send feedback</button><button class="btn" data-act="close">Cancel</button></div>`, true);
}

/* ================= updates ================= */
const UPD = { pending: null };
async function checkUpdate(quiet) {
  if (STORE_BUILD) {
    if (quiet) return;
    if (/^[A-Z0-9]{12}$/.test(STORE_PRODUCT || "")) return openUrl(`ms-windows-store://pdp/?ProductId=${STORE_PRODUCT}`);
    notify("info", "Microsoft Store updates", "Open Microsoft Store and choose Library to check for updates.");
    return;
  }
  if (!isDesktop()) { if (!quiet) notify("info", "Updates work in the installed app"); return; }
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const u = await check({ timeout: 20000 });
    if (!u) { if (!quiet) notify("ok", "E-Pandu is up to date", `You have the newest version, ${INFO.version}.`); return; }
    UPD.pending = u;
    updateChip();
    // Show the update right away the first time it's found, unless the teacher is in the middle of something.
    if (UPD.shown !== u.version && !$("modal").classList.contains("open")) { UPD.shown = u.version; return showUpdate(); }
    notify("info", `E-Pandu ${u.version} is available`, "Update now; it takes a minute.", 9000, { label: "Update now", run: showUpdate });
  } catch { if (!quiet) notify("err", "Couldn't check for updates", "Check the internet connection and try again."); }
}
// A "New version" button in the top bar stays until the update is installed.
function updateChip() {
  if (!UPD.pending || $("updchip")) return;
  const b = document.createElement("button");
  b.id = "updchip"; b.className = "btn sm chalk"; b.dataset.act = "update";
  b.innerHTML = `${icon("sync")} Update to ${esc(UPD.pending.version)}`;
  $("sync")?.before(b);
}
function showUpdate() {
  const u = UPD.pending; if (!u) return;
  const notes = (u.body || "").split("\n").map((l) => l.replace(/^[-*]\s*/, "").trim()).filter(Boolean);
  openM(`<div class="row between"><h2>E-Pandu ${esc(u.version)} is ready</h2><button class="btn sm" data-act="close">Later</button></div><p class="mute">You have ${esc(INFO.version)}. Your records stay as they are, and a backup is made first.</p>${notes.length ? `<div class="card tint"><b>What's new</b><ul style="margin:10px 0 0;padding-left:20px;line-height:1.8">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>` : ""}<div><div class="prog" style="background:var(--panel);width:100%"><i id="upbar"></i></div><div class="note" id="uplab">E-Pandu restarts after updating.</div></div><div class="row"><button class="btn chalk" data-act="install">Update now</button></div>`, true);
}
async function installUpdate(btn) {
  btn.disabled = true;
  try {
    await call("backup_now");
    let total = 0, got = 0;
    await UPD.pending.downloadAndInstall((ev) => {
      if (ev.event === "Started") total = ev.data.contentLength || 0;
      if (ev.event === "Progress") { got += ev.data.chunkLength; const p = total ? Math.round((got / total) * 100) : 50; $("upbar").style.width = p + "%"; $("uplab").textContent = `Downloading… ${p}%`; }
      if (ev.event === "Finished") { $("upbar").style.width = "100%"; $("uplab").textContent = "Installing. E-Pandu restarts in a moment."; }
    });
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (e) { btn.disabled = false; fail(e, "The update didn't finish"); }
}

/* ================= teacher photo ================= */
// Square-crop and shrink a photo, keep it with the account, and send it with every class so students see it.
async function shrinkPhoto(file) {
  const img = await createImageBitmap(file), side = Math.min(img.width, img.height), cv = document.createElement("canvas");
  cv.width = cv.height = 320;
  cv.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 320, 320);
  return cv.toDataURL("image/jpeg", 0.82);
}
async function setMyPhoto(photo) {
  await kvSet("account", { ...(kv("account") || {}), photo });
  await saveMany("classes", classes());
  paintTop(); await render(true);
  syncNow().then(() => paintTop());
}
document.addEventListener("change", async (e) => {
  if (e.target.id !== "tphoto" && e.target.id !== "tphoto2") return;
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try { notify("info", "Saving your photo…"); await setMyPhoto(await shrinkPhoto(f)); notify("ok", "Photo saved", "Your students see it on class cards, announcements and chat."); }
  catch { notify("err", "Couldn't use that photo", "Try a JPG or PNG picture."); }
});
document.addEventListener("input", (e) => { if (e.target.id === "thq") { S.msg.q = e.target.value; const pos = e.target.selectionStart; render(true).then(() => { const i = $("thq"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }); } });

/* ================= message options and swipe to reply ================= */
function openMsgMenu(id, btn) {
  closeMenus();
  const m = byId("messages", id); if (!m) return;
  const items = [["treply", "Reply", "reply"], ["tcopy", "Copy text", "copy"], ...(m.fromTeacher ? [["tedit", "Edit", "edit"]] : []), ["tfwd", "Forward", "forward"], ["tdel", "Delete", "trash"]];
  const el = document.createElement("div");
  el.className = "mmenu"; el.id = "mmenu";
  el.innerHTML = items.map(([a, l, ic]) => `<button data-act="${a}" data-id="${id}" class="${a === "tdel" ? "danger" : ""}">${icon(ic)}${l}</button>`).join("");
  document.body.appendChild(el);
  const r = btn.getBoundingClientRect(), w = 200, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left - (m.fromTeacher ? w - r.width : 0))) + "px";
  el.style.top = (r.bottom + h + 8 > innerHeight ? r.top - h - 6 : r.bottom + 6) + "px";
}
const closeMenus = () => $("mmenu")?.remove();
document.addEventListener("click", (e) => {
  if (!e.target.closest("#mmenu,[data-act=tmsgmenu]")) closeMenus();
  const j = e.target.closest("[data-jump]");
  if (j?.dataset.jump) { const el = document.querySelector(`[data-mid="${j.dataset.jump}"]`); if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200); } }
}, true);
document.addEventListener("input", (e) => { if (e.target.id === "fwdq") { const q = e.target.value.trim().toLowerCase(); document.querySelectorAll(".fwdlist [data-s]").forEach((b) => (b.hidden = !!q && !b.dataset.s.includes(q))); } });
const SW = { row: null, x0: 0, y0: 0, dx: 0, on: false };
document.addEventListener("pointerdown", (e) => { const row = e.target.closest(".chat .mrow:not(.gone)"); if (!row || e.target.closest("button,a") || e.button !== 0) return; Object.assign(SW, { row, x0: e.clientX, y0: e.clientY, dx: 0, on: false }); });
document.addEventListener("pointermove", (e) => {
  if (!SW.row) return;
  const dx = e.clientX - SW.x0, dy = e.clientY - SW.y0;
  if (!SW.on) { if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { SW.row = null; return; } if (dx > 10 && dx > Math.abs(dy)) SW.on = true; else return; }
  getSelection()?.removeAllRanges();
  SW.dx = Math.max(0, Math.min(dx, 90)); SW.row.style.transform = `translateX(${SW.dx}px)`; SW.row.classList.toggle("swiping", SW.dx > 55);
});
const endSwipe = async () => {
  if (!SW.row) return;
  const row = SW.row, go = SW.on && SW.dx > 55;
  row.style.transition = "transform .2s"; row.style.transform = ""; row.classList.remove("swiping"); setTimeout(() => (row.style.transition = ""), 220);
  SW.row = null;
  if (go) { S.msg.reply = byId("messages", row.dataset.mid); S.msg.edit = null; await render(true); $("msgin")?.focus(); }
};
document.addEventListener("pointerup", endSwipe);
document.addEventListener("pointercancel", endSwipe);

/* ================= sign in / create account ================= */
function showWelcome() {
  const w = $("welcome");
  w.innerHTML = `<section class="board"><div><div class="mark" style="margin-bottom:18px">${MARK}</div><div class="hi">E-Pandu</div><h1>Your teaching, in one place</h1><ul><li>Class records that compute grades your school's way</li><li>Attendance in seconds, schedule and tasks</li><li>Lessons, materials and a question bank</li><li>A student app for grades, announcements, work and chat</li><li>Works offline; syncs when you're online</li></ul></div><div class="tray"></div></section>
  <div class="side-form"><div class="tools"><button class="icb" data-act="theme" aria-label="Switch theme" id="themebtn2"></button></div>
   <form id="authform" novalidate><div class="seg" style="width:100%"><button type="button" data-mode="up" class="on" style="flex:1">Create account</button><button type="button" data-mode="in" style="flex:1">Sign in</button></div>
    <div><h1 id="authtitle">Create your teacher account</h1><p class="mute" id="authsub" style="margin-top:8px">Your first 30 days include student features free, with no card needed. After that, your records stay free in Basic.</p></div>
    <div id="upfields" class="form"><label>Your name<input id="u_name" placeholder="e.g. Prof. Maria Santos" autocomplete="name"></label><label>School<input id="u_school" placeholder="e.g. Mindanao State University"></label></div>
    <label>Email<input id="u_email" type="email" autocomplete="email" autocapitalize="off"></label>
    <label>Password<input id="u_pw" type="password" autocomplete="new-password" placeholder="At least 8 characters"></label>
    <div class="field-err" id="uerr" hidden></div>
    <div class="mailnote" id="mailnote" hidden><b id="mailtitle">Check your email</b><p id="mailtext"></p><button class="linkbtn" type="button" id="resend">Send the email again</button></div>
    <button class="btn pri" id="ubtn" type="submit" style="min-height:50px;font-size:16.5px">Create account</button>
    <button class="linkbtn" type="button" id="forgot" hidden>Forgot your password?</button>
   </form></div>`;
  w.classList.remove("hide");
  themeBtn();
  let mode = "up";
  const setMode = (m) => {
    mode = m;
    w.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
    $("upfields").hidden = m === "in"; $("forgot").hidden = m === "up";
    $("authtitle").textContent = m === "up" ? "Create your teacher account" : "Welcome back";
    $("authsub").textContent = m === "up" ? `Your first 30 days include student features free, with no card needed. After that, your records stay free in Basic.` : "Sign in with your E-Pandu account.";
    $("ubtn").textContent = m === "up" ? "Create account" : "Sign in";
    $("u_pw").autocomplete = m === "up" ? "new-password" : "current-password";
  };
  w.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
  $("forgot").onclick = async () => { const em = val("u_email"); if (!em) return flag("u_email", "Enter your email first"); try { await resetPassword(em); notify("ok", "Check your email", "We sent a link to reset your password."); } catch (x) { fail(x); } };
  const mailNote = (email, notYet) => {
    $("mailtitle").textContent = notYet ? "Confirm your email first" : "Check your email";
    $("mailtext").innerHTML = `We sent a link to <b>${esc(email)}</b>. Open it and click <b>Confirm</b>, then come back and click <b>Sign in</b>. Can't find it? Look in Spam.`;
    $("mailnote").hidden = false; $("mailnote").dataset.email = email;
  };
  $("resend").onclick = () => busy($("resend"), "Sending", async () => {
    try { await resendConfirmation($("mailnote").dataset.email); notify("ok", "Email sent", "Check your inbox for the new link."); } catch (x) { fail(x, "Couldn't send it"); }
  });
  $("authform").onsubmit = (e) => {
    e.preventDefault();
    const err = $("uerr"); err.hidden = true;
    const show = (m) => { err.textContent = m; err.hidden = false; notify("err", "Couldn't continue", m); };
    const email = val("u_email"), pw = $("u_pw").value;
    if (mode === "up" && !val("u_name")) return show("Enter your name.");
    if (!/^\S+@\S+\.\S+$/.test(email)) return show("Enter a valid email.");
    if (pw.length < (mode === "up" ? 8 : 1)) return show(mode === "up" ? "Use a password of at least 8 characters." : "Enter your password.");
    busy($("ubtn"), mode === "up" ? "Creating your account" : "Signing in", async () => {
      try {
        const acc = mode === "up" ? await signUp({ email, password: pw, name: val("u_name"), school: val("u_school") }) : await signIn({ email, password: pw });
        if (acc.pending) { setMode("in"); mailNote(email, false); return notify("ok", "Account created", "Confirm your email, then sign in.", 6000); }
        $("mailnote").hidden = true;
        w.classList.add("hide");
        if (!location.hash) history.replaceState(null, "", "#today");
        await render();
        notify("ok", mode === "up" ? `Welcome to E-Pandu, ${acc.name.split(" ")[0] || "teacher"}!` : "Welcome back!", trialActive(acc) ? `Your free trial runs until ${fmtDate(acc.trialEnds, { month: "long", day: "numeric" })}.` : "You're signed in.", 6000);
        syncNow().then(() => render(true));
      } catch (x) {
        if (x.unconfirmed) { mailNote(email, true); return notify("err", "Confirm your email first", "Open the link we sent you, then sign in."); }
        const m = errText(x);
        show(/failed to fetch|network/i.test(m) ? "No internet connection. Connect once to create or sign in to your account; after that E-Pandu works offline." : m.includes("already registered") ? "That email already has an account. Choose Sign in." : m);
      }
    });
  };
  setTimeout(() => $("u_name")?.focus(), 300);
}

/* ================= start ================= */
function themeBtn() { const d = document.documentElement.classList.contains("dark"); for (const b of [$("themebtn"), $("themebtn2")]) if (b) b.innerHTML = icon(d ? "sun" : "moon"); }
function remindTasks() {
  const tomorrow = new Date(Date.now() + 86400000), iso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
  const due = all("tasks").filter((t) => !t.done && t.remind && (t.due === iso || t.due === todayISO()));
  for (const t of due.slice(0, 3)) notify("info", t.due === todayISO() ? "Due today" : "Due tomorrow", t.title, 9000);
}
(async function boot() {
  themeBtn();
  const bar = $("splashbar"), st = $("splashst");
  try {
    bar.style.width = "40%";
    await load();
    INFO = await call("info");
    bar.style.width = "100%"; st.textContent = "Ready";
    await sleep(350);
  } catch (e) { st.textContent = "E-Pandu couldn't open your records: " + errText(e); return; }
  $("splash").classList.add("hide");
  if (import.meta.env.DEV && location.search.includes("devaccount") && !kv("account")) await kvSet("account", { userId: "dev", email: "teacher@example.com", name: "Prof. Sample Teacher", school: "Sample College", plan: "trial", trialStartedAt: new Date().toISOString(), trialEnds: new Date(Date.now() + (location.search.includes("expired") ? -1 : 25) * 86400000).toISOString(), paidUntil: null });
  if (!kv("account")) return showWelcome();
  if (!location.hash) history.replaceState(null, "", "#today");
  await render();
  remindTasks();
  SYNC.last = kv("lastSync");
  SYNC.state = navigator.onLine ? "idle" : "offline";
  paintTop();
  const pendingToast = (got) => { const p = got?.pending || []; if (p.length) notify("info", p.length > 1 ? `${p.length} students want to join` : `${p[0].first} ${p[0].last} wants to join`, "Approve them if they're really your students.", 7000, { label: "Review", run: () => (location.hash = "today") }); };
  syncNow().then((got) => { render(true); pendingToast(got); if (got?.messages) notify("info", `${got.messages} new message${got.messages > 1 ? "s" : ""}`, "From your students.", 5000, { label: "Open messages", run: () => (location.hash = "messages") }); });
  setInterval(async () => { if (!kv("account")) return; const n = all("messages").length, w = all("submissions").length; const got = await syncNow(); if (got?.pending?.length) { render(true); pendingToast(got); } if (all("messages").length !== n || all("submissions").length !== w) { render(true); if (got?.messages) notify("info", `${got.messages} new message${got.messages > 1 ? "s" : ""}`, "", 4000, { label: "Open", run: () => (location.hash = "messages") }); } }, 60000);
  addEventListener("online", () => syncNow().then(() => render(true)));
  addEventListener("offline", () => { SYNC.state = "offline"; paintTop(); });
  setTimeout(() => checkUpdate(true), 5000);
  setInterval(() => checkUpdate(true), 3 * 3600 * 1000);
})();
