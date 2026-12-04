// Small shared helpers for the teacher app: escaping, icons, notifications, busy buttons, dialogs.

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16); }));
export const val = (id) => ($(id)?.value ?? "").trim();
export const errText = (e) => (typeof e === "string" ? e : e?.message || e?.error_description || "Something went wrong. Please try again.");

export const I = {
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  crown: '<path d="m3 7 4 4 5-6 5 6 4-4-2 11H5L3 7Z"/><path d="M6 21h12"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  reply: '<path d="M10 7 4 12l6 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/>',
  forward: '<path d="M14 7l6 5-6 5"/><path d="M20 12H10a6 6 0 0 0-6 6v1"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
  cls: '<path d="M4 6h16v12H4z"/><path d="M8 21h8M12 18v3"/>',
  att: '<path d="M9 14l2 2 4-4"/><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  book: '<path d="M4 5c3-1.5 6-1.5 8 .5 2-2 5-2 8-.5v14c-3-1.5-6-1.5-8 .5-2-2-5-2-8-.5z"/><path d="M12 5.5v14"/>',
  rep: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 13h6M9 17h6M9 9h3"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  task: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>',
  print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  clip: '<path d="M21 11.5 12.5 20a5 5 0 0 1-7-7L14 4.5a3.5 3.5 0 0 1 5 5L10.5 18a2 2 0 0 1-3-3L15 7.5"/>',
  folder: '<path d="M3 6h7l2 2h9v11H3z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  sync: '<path d="M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2"/><path d="M21 4v5h-5M3 20v-5h5"/>',
};
export const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${I[k]}</svg>`;

const NI = { ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', err: '<path d="M7 7l10 10M17 7 7 17"/>', info: '<path d="M12 11v6M12 7.5h.01"/>' };
// Short confirmations leave quickly; problems stay long enough to read. The same message shown again
// updates the one on screen with a count instead of stacking a copy, and hovering keeps a message open.
const TOAST_MS = { ok: 3200, info: 4200, err: 6500 };
export function notify(kind, title, msg = "", ms, action) {
  const box = $("toasts"), key = `${kind}|${title}|${msg}`;
  ms ??= TOAST_MS[kind] || 4200;
  const same = [...box.children].find((x) => x.dataset.key === key && !x.classList.contains("out"));
  if (same) {
    const count = (Number(same.dataset.count) || 1) + 1;
    same.dataset.count = count;
    same.querySelector(".ncount").textContent = `×${count}`;
    same.restart(ms);
    return;
  }
  const n = document.createElement("div");
  n.className = "nt " + kind;
  n.dataset.key = key;
  n.setAttribute("role", kind === "err" ? "alert" : "status");
  n.innerHTML = `<div class="ni"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${NI[kind] || NI.info}</svg></div><div><b>${esc(title)}<span class="ncount"></span></b>${msg ? `<p>${esc(msg)}</p>` : ""}${action ? `<button class="linkbtn">${esc(action.label)}</button>` : ""}</div><button class="nx" aria-label="Dismiss">×</button>`;
  let timer;
  const kill = () => { clearTimeout(timer); n.classList.add("out"); setTimeout(() => n.remove(), 300); };
  n.restart = (wait) => { clearTimeout(timer); timer = setTimeout(kill, wait); };
  n.onmouseenter = () => clearTimeout(timer);
  n.onmouseleave = () => n.restart(2000);
  n.querySelector(".nx").onclick = kill;
  if (action) n.querySelector(".linkbtn").onclick = () => { action.run(); kill(); };
  box.appendChild(n);
  const shown = [...box.children].filter((x) => !x.classList.contains("out"));
  shown.slice(0, Math.max(0, shown.length - 3)).forEach((x) => x.querySelector(".nx").click());
  n.restart(ms);
}
export const fail = (e, title = "That didn't work") => notify("err", title, errText(e));

export async function busy(btn, label, fn) {
  if (btn?.classList.contains("busy")) return;
  const html = btn?.innerHTML;
  if (btn) { btn.classList.add("busy"); btn.innerHTML = `<span class="spin"></span>${esc(label)}`; }
  const t0 = performance.now();
  try { return await fn(); }
  catch (e) { fail(e); }
  finally {
    const left = 300 - (performance.now() - t0);
    if (left > 0) await sleep(left);
    if (btn && document.body.contains(btn)) { btn.classList.remove("busy"); btn.innerHTML = html; }
  }
}
export function flag(id, msg) {
  const el = $(id);
  if (el) { el.classList.add("bad"); el.focus(); el.addEventListener("input", () => el.classList.remove("bad"), { once: true }); }
  notify("err", msg);
  return false;
}
export function loading() { const b = $("loadbar"); b.classList.remove("on"); void b.offsetWidth; b.classList.add("on"); setTimeout(() => b.classList.remove("on"), 600); }

export function openM(html, narrow) {
  $("sheet").className = "sheet" + (narrow ? " narrow" : "");
  $("sheet").innerHTML = html;
  $("modal").classList.add("open");
  setTimeout(() => $("sheet").querySelector("[autofocus],input:not([type=checkbox]):not([disabled]),textarea,select")?.focus(), 60);
}
export const closeM = () => $("modal").classList.remove("open");
export function confirmBox(title, msg, okLabel, run, danger) {
  openM(`<h2>${esc(title)}</h2><p class="mute">${esc(msg)}</p><div class="row"><button class="btn ${danger ? "danger" : "pri"}" id="cfok">${esc(okLabel)}</button><button class="btn" data-act="close">Cancel</button></div>`, true);
  $("cfok").onclick = (e) => busy(e.currentTarget, "Working", async () => { await run(); closeM(); });
}

// Dates and times
export const pad = (n) => String(n).padStart(2, "0");
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fmtDate = (iso, opts = { month: "short", day: "numeric" }) => { if (!iso) return ""; const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso); return isNaN(d) ? iso : d.toLocaleDateString("en-PH", opts); };
export const fmtTime = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" }); };
export const hm = (t) => { if (!t) return ""; let [h, m] = t.split(":").map(Number); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${h}:${pad(m)} ${ap}`; };
export const mins = (t) => { const [h, m] = (t || "0:0").split(":").map(Number); return h * 60 + m; };
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const days1 = (d) => (d || []).map((x) => ({ Mon: "M", Tue: "T", Wed: "W", Thu: "Th", Fri: "F", Sat: "S", Sun: "Su" })[x]).join("");
export const dayName = () => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date().getDay()];
export const ago = (iso) => { if (!iso) return "never"; const s = (Date.now() - new Date(iso)) / 1000; if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + " min ago"; if (s < 86400) return Math.floor(s / 3600) + " h ago"; return fmtDate(iso); };
export const bytes = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
