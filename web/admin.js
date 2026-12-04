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
function notify(kind, title, msg = "") { const n = document.createElement("div"); n.className = "nt " + kind; n.innerHTML = `<div class="ni">${kind === "ok" ? "✓" : "!"}</div><div><b>${esc(title)}</b>${msg ? `<p>${esc(msg)}</p>` : ""}</div>`; $("toasts").appendChild(n); setTimeout(() => n.remove(), 4000); }

let T = [], F = [];
async function load() {
  const [t, f] = await Promise.all([sb.rpc("admin_teachers"), sb.from("feedback").select("*").order("created_at", { ascending: false }).limit(200)]);
  if (t.error) throw t.error;
  T = t.data; F = f.data || [];
}
function status(t) {
  if (t.plan === "comp") return '<span class="tag ok">Complimentary</span>';
  if (t.paid_until && new Date(t.paid_until) > new Date()) return `<span class="tag ok">Paid to ${day(t.paid_until)}</span>`;
  if (t.plan === "trial" && new Date(t.trial_ends) > new Date()) return `<span class="tag warn">Trial to ${day(t.trial_ends)}</span>`;
  return '<span class="tag">Basic</span>';
}
function render() {
  const paying = T.filter((t) => t.plan === "paid" && t.paid_until && new Date(t.paid_until) > new Date()).length;
  const open = F.filter((f) => !f.done);
  $("app").innerHTML = `<div class="admin"><div class="row between"><div class="row"><div class="mark"><svg viewBox="0 0 32 32" fill="none" stroke="#1e3d36" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8c4-2 8-2 12 1 4-3 8-3 12-1v17c-4-2-8-2-12 1-4-3-8-3-12-1z"/><path d="M16 9v17"/></svg></div><h1>E-Pandu admin</h1></div><button class="btn sm" data-act="out">Sign out</button></div>
  <div class="row" style="gap:14px"><div class="card" style="flex:1"><div class="mute small">Teachers</div><div class="big" style="font-size:32px">${T.length}</div></div><div class="card" style="flex:1"><div class="mute small">Paying</div><div class="big" style="font-size:32px">${paying}</div><div class="small mute">₱${(paying * PRICE_MONTHLY).toLocaleString()} a month</div></div><div class="card" style="flex:1"><div class="mute small">On trial</div><div class="big" style="font-size:32px">${T.filter((t) => t.plan === "trial" && new Date(t.trial_ends) > new Date()).length}</div></div></div>
  <div class="card"><h2>Teachers</h2><div class="scroll" style="margin-top:10px"><table><tr><th>Teacher</th><th>School</th><th>Status</th><th class="num">Classes</th><th class="num">Students on app</th><th>Joined</th><th>Note</th><th></th></tr>
  ${T.map((t) => `<tr><td><b>${esc(t.name || "—")}</b><div class="small mute">${esc(t.email)}</div></td><td>${esc(t.school)}</td><td>${status(t)}</td><td class="num">${t.classes}</td><td class="num">${t.students}</td><td class="small">${day(t.created_at)}</td><td class="small">${esc(t.note)}</td>
   <td><div class="row" style="flex-wrap:nowrap"><select data-months="${t.id}" style="width:auto;min-height:36px"><option value="1">+1 month</option><option value="3">+3 months</option><option value="6">+6 months</option><option value="12">+12 months</option></select><button class="btn sm pri" data-act="paid" data-id="${t.id}">Add</button><button class="btn sm" data-act="comp" data-id="${t.id}">${t.plan === "comp" ? "End complimentary" : "Make complimentary"}</button></div></td></tr>`).join("") || '<tr><td colspan="8" class="empty">No teachers yet.</td></tr>'}</table></div></div>
  <div class="card"><h2>Payments and feedback</h2><p class="small mute">${open.length} not yet handled.</p><div class="list" style="margin-top:10px">${F.map((f) => `<div class="row between" style="padding:12px 0;${f.done ? "opacity:.5" : ""}"><div style="flex:1;min-width:240px"><span class="tag ${f.kind === "Payment" ? "warn" : "blue"}">${esc(f.kind)}</span> <b>${esc(f.email)}</b> <span class="small mute">${day(f.created_at)} · ${esc(f.app)}</span><div style="margin-top:4px;white-space:pre-wrap">${esc(f.body)}</div></div>${f.done ? "" : `<button class="btn sm" data-act="done" data-id="${f.id}">Mark handled</button>`}</div>`).join("") || '<p class="empty">Nothing yet.</p>'}</div></div></div>`;
}
function login(msg = "") {
  $("app").innerHTML = `<div class="auth"><div class="board"><h1>E-Pandu admin</h1><p>For the E-Pandu administrator only.</p></div><form id="f"><label>Email<input id="e" type="email" autocomplete="email"></label><label>Password<input id="p" type="password" autocomplete="current-password"></label><div class="err">${esc(msg)}</div><button class="btn pri wide">Sign in</button></form><p class="small mute">Use the same email as the admin account (areedzgonzales@gmail.com). If it has no account yet, create one first on the student page with that email.</p></div>`;
  $("f").onsubmit = async (ev) => { ev.preventDefault(); const { error } = await sb.auth.signInWithPassword({ email: $("e").value.trim(), password: $("p").value }); if (error) return login(error.message === "Invalid login credentials" ? "The email or password is wrong." : error.message); start(); };
}
document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-act]"); if (!t) return; const d = t.dataset;
  try {
    if (d.act === "out") { await sb.auth.signOut(); return login(); }
    if (d.act === "paid") { const m = +document.querySelector(`[data-months="${d.id}"]`).value; const note = prompt("Note (e.g. GCash reference)", "") ?? ""; const { error } = await sb.rpc("admin_set_plan", { p_teacher: d.id, p_plan: "paid", p_months: m, p_note: note || null }); if (error) throw error; await load(); render(); return notify("ok", `${m} month${m > 1 ? "s" : ""} added`); }
    if (d.act === "comp") { const on = T.find((x) => x.id === d.id).plan !== "comp"; const { error } = await sb.rpc("admin_set_complimentary", { p_teacher: d.id, p_on: on, p_note: null }); if (error) throw error; await load(); render(); return notify("ok", on ? "Student features are now free for this teacher" : "Complimentary access ended"); }
    if (d.act === "done") { const { error } = await sb.from("feedback").update({ done: true }).eq("id", d.id); if (error) throw error; await load(); render(); return notify("ok", "Marked as handled"); }
  } catch (x) { notify("err", "That didn't work", x.message); }
});
async function start() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return login();
  try { await load(); render(); } catch (x) { await sb.auth.signOut(); login(x.message?.includes("administrator") ? "This account isn't the administrator." : x.message); }
}
start();
