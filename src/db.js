import { LOCAL_EDITION } from "./edition.js";

// The teacher's data, kept in memory for instant screens and saved on this computer (Rust + SQLite).
// Collections that also live in the cloud are saved with a "dirty" mark until the next sync.

export const isDesktop = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function call(cmd, args = {}) {
  if (isDesktop()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke("api", { cmd, args });
  }
  const r = await fetch("/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd, args }) });
  const j = await r.json();
  if ("err" in j) throw j.err;
  return j.ok;
}

export async function openPath(path) {
  if (!isDesktop()) return false;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_path", { path });
  return true;
}

export async function openUrl(url) {
  if (isDesktop()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    return openUrl(url);
  }
  window.open(url, "_blank", "noopener");
}

/** Collections mirrored to the cloud (their changes are queued for sync). */
export const SYNCED = new Set(LOCAL_EDITION ? [] : ["classes", "students", "posts", "assignments", "submissions", "messages"]);

export const D = { docs: {}, kv: {} };
export const all = (coll) => D.docs[coll] || [];
export const byId = (coll, id) => all(coll).find((d) => d.id === id);
export const ofClass = (coll, classId) => all(coll).filter((d) => d.classId === classId);

export async function load() {
  const r = await call("load");
  D.docs = r.docs || {};
  D.kv = r.kv || {};
}

/** Saves a document. `sync: false` keeps it out of the next sync even in a synced collection. */
export async function save(coll, doc, { sync = true } = {}) {
  const dirty = sync && SYNCED.has(coll);
  const list = D.docs[coll] || (D.docs[coll] = []);
  const i = list.findIndex((d) => d.id === doc.id);
  const next = { ...doc, _dirty: dirty || doc._dirty };
  if (i >= 0) list[i] = next; else list.push(next);
  await call("put", { coll, id: doc.id, doc: next, dirty });
  return next;
}

export async function saveMany(coll, docs, { sync = true } = {}) {
  const dirty = sync && SYNCED.has(coll);
  const list = D.docs[coll] || (D.docs[coll] = []);
  for (const doc of docs) {
    const i = list.findIndex((d) => d.id === doc.id);
    if (i >= 0) list[i] = { ...doc }; else list.push({ ...doc });
  }
  await call("put_many", { items: docs.map((doc) => ({ coll, id: doc.id, doc, dirty })) });
}

export async function remove(coll, id) {
  D.docs[coll] = all(coll).filter((d) => d.id !== id);
  await call("delete", { coll, id, sync: SYNCED.has(coll) });
}

export async function kvSet(key, value) {
  D.kv[key] = value;
  await call("kv_set", { key, value });
}
export const kv = (key, fallback = null) => (D.kv[key] ?? fallback);
