// The download page: offers the right installer for the visitor's computer and shows the current version.
import "@fontsource/lexend/400.css";
import "@fontsource/lexend/600.css";
import "@fontsource/lexend/700.css";
import "./download.css";

const $ = (id) => document.getElementById(id);
const ua = navigator.userAgent;
const platform = (navigator.userAgentData?.platform || navigator.platform || "").toLowerCase();
const phone = /Android|iPhone|iPad|iPod/i.test(ua) || (platform.includes("mac") && navigator.maxTouchPoints > 1);
const linux = !phone && (platform.includes("linux") || /Linux|X11|CrOS/.test(ua));
const mac = !phone && platform.includes("mac");

function showOs(os, focus) {
  for (const name of ["windows", "linux"]) {
    const on = name === os, tab = $(`tab-${name}`);
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`os-${name}`).hidden = !on;
    if (on && focus) tab.focus();
  }
}
for (const name of ["windows", "linux"]) $(`tab-${name}`).addEventListener("click", () => showOs(name));
$("tab-windows").parentElement.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  showOs($("tab-windows").getAttribute("aria-selected") === "true" ? "linux" : "windows", true);
});

const primary = $("primary"), meta = $("primary-meta"), also = $("also");
if (linux) {
  showOs("linux");
  primary.textContent = "Download for Linux";
  primary.href = "/api/download?file=appimage";
  meta.textContent = "AppImage for 64-bit Linux";
  also.firstChild.textContent = "Also for Windows. ";
} else if (mac) {
  primary.textContent = "See downloads";
  primary.href = "#downloads";
  meta.textContent = "E-Pandu is for Windows and Linux. A Mac version isn't available yet.";
  also.hidden = true;
} else if (phone) {
  // A teacher reading this on a phone needs the page on their computer, so offer to send or copy the link.
  const link = location.origin + "/download";
  primary.textContent = navigator.share ? "Send this page to your computer" : "Copy the link to this page";
  primary.href = link;
  meta.textContent = "E-Pandu for teachers runs on a Windows or Linux computer. Students use the student app on their phones.";
  also.innerHTML = '<a href="/">Open the student app</a>';
  primary.addEventListener("click", async (e) => {
    e.preventDefault();
    try {
      if (navigator.share) await navigator.share({ title: "Download E-Pandu", url: link });
      else { await navigator.clipboard.writeText(link); meta.textContent = "Link copied. Open it on your computer to download E-Pandu."; }
    } catch {}
  });
}

const size = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
fetch("/api/download?file=info").then((r) => (r.ok ? r.json() : null)).then((info) => {
  if (!info?.version) return;
  $("version").textContent = `Version ${info.version}`;
  $("version").hidden = false;
  for (const el of document.querySelectorAll("[data-size]")) {
    const f = info.files?.[el.dataset.size];
    if (f?.size) el.textContent = size(f.size);
  }
  const kind = linux ? "appimage" : !mac && !phone ? "exe" : null;
  if (kind && info.files?.[kind]?.size) meta.textContent = `Version ${info.version}, ${size(info.files[kind].size)}`;
}).catch(() => {});
