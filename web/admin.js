// E-Pandu administrator page: teachers, trials and subscriptions, and payment references.
import "@fontsource/lexend/400.css";
import "@fontsource/lexend/600.css";
import "./web.css";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_KEY, PRICE_MONTHLY } from "../src/shared/config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: "guro-admin-auth" } });
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) : "—");
const later = (iso) => Date.parse(iso) > Date.now();
function notify(kind, title, msg = "") {
  const n = document.createElement("div");
  n.className = "nt " + kind;
  n.setAttribute("role", kind === "err" ? "alert" : "status");
  n.innerHTML = `<div class="ni">${kind === "ok" ? "✓" : "!"}</div><div><b>${esc(title)}</b>${msg ? `<p>${esc(msg)}</p>` : ""}</div>`;
  n.onclick = () => n.remove();
  $("toasts").appendChild(n);
  while ($("toasts").children.length > 3) $("toasts").firstChild.remove();
  setTimeout(() => n.remove(), kind === "err" ? 7000 : 4000);
}

// Teachers (T), feedback and payment requests (F), and what the page is showing.
let T = [], F = [];
const V = { q: "", tf: "all", ff: "open" };
async function load() {
  const [t, f] = await Promise.all([sb.rpc("admin_teachers"), sb.from("feedback").select("*").order("created_at", { ascending: false }).limit(300)]);
  if (t.error) throw t.error;
  if (f.error) throw f.error;
  T = t.data || []; F = f.data || [];
}

// One status per teacher, in order of what decides their access.
function state(t) {
  if (t.plan === "comp") return { key: "comp", tag: '<span class="tag ok">Complimentary</span>' };
  if (later(t.paid_until)) return { key: "paid", tag: `<span class="tag ok">Paid to ${day(t.paid_until)}</span>` };
  if (later(t.polar_trial_ends)) return t.polar_trial_cancels
    ? { key: "trial", tag: `<span class="tag warn">Trial to ${day(t.polar_trial_ends)} · cancelled</span>` }
    : { key: "paid", tag: `<span class="tag ok">Subscribed · first charge ${day(t.polar_trial_ends)}</span>` };
  if (t.plan === "trial" && later(t.trial_ends)) return { key: "trial", tag: `<span class="tag warn">Trial to ${day(t.trial_ends)}</span>` };
  return { key: "basic", tag: '<span class="tag">Basic</span>' };
}
const FILTERS = [["all", "All"], ["trial", "On trial"], ["paid", "Paying"], ["comp", "Complimentary"], ["basic", "Basic"]];
const teacherOf = (f) => T.find((t) => t.id === f.sender) || T.find((t) => t.email && t.email === f.email);
const paidMonths = (f) => +(/Payment for (\d+) month/.exec(f.body || "")?.[1] || 0);

function render() {
  const counts = Object.fromEntries(FILTERS.map(([k]) => [k, k === "all" ? T.length : T.filter((t) => state(t).key === k).length]));
  const billed = T.filter((t) => later(t.paid_until) && t.plan !== "comp").length;
  const q = V.q.toLowerCase();
  const shown = T.filter((t) => (V.tf === "all" || state(t).key === V.tf) && (!q || [t.name, t.email, t.school, t.note].join(" ").toLowerCase().includes(q)));
  const open = F.filter((f) => !f.done);
  const requests = V.ff === "open" ? open : F;
  $("app").innerHTML = `<div class="admin">
  <div class="row between"><div class="row"><div class="mark"><svg viewBox="0 0 32 32" fill="none" stroke="#1e3d36" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8c4-2 8-2 12 1 4-3 8-3 12-1v17c-4-2-8-2-12 1-4-3-8-3-12-1z"/><path d="M16 9v17"/></svg></div><h1>E-Pandu admin</h1></div><div class="row"><button class="btn sm" data-act="reload">Refresh</button><button class="btn sm" data-act="out">Sign out</button></div></div>
  <div class="astats">
    <div class="card"><div class="mute small">Teachers</div><div class="anum">${T.length}</div></div>
    <div class="card"><div class="mute small">On free trial</div><div class="anum">${counts.trial}</div></div>
    <div class="card"><div class="mute small">Paying</div><div class="anum">${counts.paid}</div><div class="small mute">About ₱${(billed * PRICE_MONTHLY).toLocaleString()} a month from paid time</div></div>
    <div class="card"><div class="mute small">Requests to handle</div><div class="anum ${open.length ? "warn" : ""}">${open.length}</div></div>
  </div>
  <div class="card"><div class="row between"><h2>Teachers</h2><input id="aq" class="asearch" type="search" placeholder="Search name, email, school or note" value="${esc(V.q)}" aria-label="Search teachers"></div>
    <div class="seg mini2 afilter">${FILTERS.map(([k, l]) => `<button data-tf="${k}" class="${V.tf === k ? "on" : ""}">${l} <span class="mute">${counts[k]}</span></button>`).join("")}</div>
    <div class="scroll" style="margin-top:12px"><table class="ateach"><tr><th>Teacher</th><th>Status</th><th class="num">Classes</th><th class="num">Students</th><th>Joined</th><th>Note</th><th>Manage</th></tr>
    ${shown.map((t) => { const s = state(t); return `<tr><td><b>${esc(t.name || "—")}</b><div class="small mute">${esc(t.email)}</div><div class="small mute">${esc(t.school)}</div></td><td>${s.tag}${t.polar_customer ? '<div class="small mute">Polar customer</div>' : ""}</td><td class="num">${t.classes}</td><td class="num">${t.students}</td><td class="small">${day(t.created_at)}${t.last_seen ? `<div class="mute">Seen ${day(t.last_seen)}</div>` : ""}</td>
      <td><input class="anote" data-note="${t.id}" value="${esc(t.note)}" placeholder="Add a note" maxlength="500" aria-label="Note for ${esc(t.name || t.email)}"></td>
      <td><div class="amanage"><div class="row" style="flex-wrap:nowrap;gap:6px"><select data-months="${t.id}" aria-label="Months to add"><option value="1">1 month</option><option value="3">3 months</option><option value="6">6 months</option><option value="12">12 months</option></select><button class="btn sm pri" data-act="paid" data-id="${t.id}">Add paid time</button></div>
        <div class="row" style="gap:6px"><button class="btn sm" data-act="comp" data-id="${t.id}" ${t.plan === "comp" ? 'data-confirm="End complimentary?"' : ""}>${t.plan === "comp" ? "End complimentary" : "Make complimentary"}</button><button class="btn sm" data-act="trial" data-id="${t.id}" data-confirm="Give 30 days?">Give 30-day trial</button>${later(t.manual_paid_until) || (t.plan === "trial" && later(t.trial_ends) && !later(t.polar_trial_ends)) ? `<button class="btn sm danger" data-act="basic" data-id="${t.id}" data-confirm="Move to Basic?">Move to Basic</button>` : ""}</div></div></td></tr>`; }).join("") || `<tr><td colspan="7" class="empty">${T.length ? "No teachers match." : "No teachers yet."}</td></tr>`}</table></div>
    <p class="small mute" style="margin-top:10px">Polar subscriptions are changed in Polar. "Move to Basic" ends paid time added here and any free trial.</p></div>
  <div class="card"><div class="row between"><h2>Payments and feedback</h2><div class="seg mini2"><button data-ff="open" class="${V.ff === "open" ? "on" : ""}">To handle <span class="mute">${open.length}</span></button><button data-ff="all" class="${V.ff === "all" ? "on" : ""}">All <span class="mute">${F.length}</span></button></div></div>
    <div class="list" style="margin-top:10px">${requests.map((f) => { const who = teacherOf(f), months = f.kind === "Payment" ? paidMonths(f) : 0; return `<div class="areq ${f.done ? "done" : ""}"><div><span class="tag ${f.kind === "Payment" ? "warn" : "blue"}">${esc(f.kind)}</span> <b>${esc(who?.name || f.email)}</b> <span class="small mute">${esc(f.email)} · ${day(f.created_at)}${f.app ? " · " + esc(f.app) : ""}</span><div class="abody">${esc(f.body)}</div></div>
      <div class="row" style="gap:6px">${months && who && !f.done ? `<button class="btn sm pri" data-act="payok" data-id="${f.id}" data-teacher="${who.id}" data-m="${months}">Add ${months} month${months > 1 ? "s" : ""} and mark handled</button>` : ""}${f.done ? `<button class="btn sm" data-act="undone" data-id="${f.id}">Reopen</button>` : `<button class="btn sm" data-act="done" data-id="${f.id}">Mark handled</button>`}</div></div>`; }).join("") || `<p class="empty">${V.ff === "open" ? "Nothing to handle." : "Nothing yet."}</p>`}</div></div>
  </div>`;
  const box = $("aq");
  box.oninput = () => { V.q = box.value; const at = box.selectionStart; render(); const nb = $("aq"); nb.focus(); nb.setSelectionRange(at, at); };
}

function login(msg = "") {
  $("app").innerHTML = `<div class="auth"><div class="board"><h1>E-Pandu admin</h1><p>For the E-Pandu administrator only.</p></div><form id="f"><label>Email<input id="e" type="email" autocomplete="email"></label><label>Password<input id="p" type="password" autocomplete="current-password"></label><div class="err">${esc(msg)}</div><button class="btn pri wide">Sign in</button></form><p class="small mute" style="text-align:center">Teachers use the E-Pandu app. Students use the student site.</p></div>`;
  $("f").onsubmit = async (ev) => { ev.preventDefault(); const { error } = await sb.auth.signInWithPassword({ email: $("e").value.trim(), password: $("p").value }); if (error) return login(error.message === "Invalid login credentials" ? "The email or password is wrong." : error.message); start(); };
}

const refresh = async () => { await load(); render(); };
// Changes that are easy to make by mistake ask for a second click instead of a pop-up.
function confirmed(t) {
  if (!t.dataset.confirm || t.dataset.armed) return true;
  const label = t.textContent;
  t.dataset.armed = "1"; t.textContent = t.dataset.confirm; t.classList.add("armed");
  setTimeout(() => { if (document.body.contains(t)) { delete t.dataset.armed; t.textContent = label; t.classList.remove("armed"); } }, 4000);
  return false;
}
async function setPlan(id, plan, months = 0) {
  const { error } = await sb.rpc("admin_set_plan", { p_teacher: id, p_plan: plan, p_months: months, p_note: null });
  if (error) throw error;
}

document.addEventListener("change", async (e) => {
  const n = e.target.closest("[data-note]");
  if (!n) return;
  const { error } = await sb.rpc("admin_set_note", { p_teacher: n.dataset.note, p_note: n.value.trim() });
  if (error) return notify("err", "Couldn't save the note", error.message);
  const t = T.find((x) => x.id === n.dataset.note); if (t) t.note = n.value.trim();
  notify("ok", "Note saved");
});
document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-act],[data-tf],[data-ff]"); if (!t) return; const d = t.dataset;
  if (d.tf) { V.tf = d.tf; return render(); }
  if (d.ff) { V.ff = d.ff; return render(); }
  if (!confirmed(t)) return;
  if (t.classList.contains("busy")) return;
  t.classList.add("busy");
  try {
    if (d.act === "out") { await sb.auth.signOut(); return login(); }
    if (d.act === "reload") { await refresh(); return notify("ok", "Up to date"); }
    if (d.act === "paid") { const m = +document.querySelector(`[data-months="${d.id}"]`).value; await setPlan(d.id, "paid", m); await refresh(); return notify("ok", `${m} month${m > 1 ? "s" : ""} added`); }
    if (d.act === "trial") { await setPlan(d.id, "trial"); await refresh(); return notify("ok", "30-day free trial started"); }
    if (d.act === "basic") { await setPlan(d.id, "free"); await refresh(); return notify("ok", "Moved to Basic", "Their students see shared classes as paused."); }
    if (d.act === "comp") { const on = T.find((x) => x.id === d.id).plan !== "comp"; const { error } = await sb.rpc("admin_set_complimentary", { p_teacher: d.id, p_on: on, p_note: null }); if (error) throw error; await refresh(); return notify("ok", on ? "Student features are now free for this teacher" : "Complimentary access ended"); }
    if (d.act === "payok") {
      await setPlan(d.teacher, "paid", +d.m);
      const { error } = await sb.from("feedback").update({ done: true }).eq("id", d.id); if (error) throw error;
      await refresh(); return notify("ok", `${d.m} month${+d.m > 1 ? "s" : ""} added`, "The request is marked as handled.");
    }
    if (d.act === "done" || d.act === "undone") { const { error } = await sb.from("feedback").update({ done: d.act === "done" }).eq("id", d.id); if (error) throw error; await refresh(); return notify("ok", d.act === "done" ? "Marked as handled" : "Reopened"); }
  } catch (x) { notify("err", "That didn't work", x.message); }
  finally { t.classList.remove("busy"); }
});
async function start() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return login();
  try { await load(); render(); } catch (x) { await sb.auth.signOut(); login(x.message?.includes("administrator") ? "This account isn't the administrator." : x.message); }
}
start();
