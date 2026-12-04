// Keeps this person's private key on the device and works out chat keys: opening the ones shared with them,
// making a new version when a chat has none or someone has left it, and sharing the current version with
// members who don't have it yet. Used by the teacher app and the student site.
import * as E from "./e2ee.js";

// Where the private key is kept on this device. Browsers store the key itself in IndexedDB, so it can't be read
// out as text. If IndexedDB isn't available, the key lasts until the page closes.
export function deviceStore(dbName = "epandu-keys") {
  if (!globalThis.indexedDB) { const m = new Map(); return { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k) }; }
  const open = () => new Promise((resolve, reject) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("keys");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("keys", mode), req = fn(tx.objectStore("keys"));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  };
  return { get: (k) => run("readonly", (s) => s.get(k)), set: (k, v) => run("readwrite", (s) => s.put(v, k)), del: (k) => run("readwrite", (s) => s.delete(k)) };
}

// Asks the E-Pandu server for its part of the sealing key (api/e2ee-pin.js). "setup" stores a new PIN check;
// "unlock" answers only for the right PIN and counts wrong ones.
export function pinService(url) {
  return async (sb, action, part) => {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Sign in again to use encrypted chat.");
    let res;
    try { res = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ action, p: E.b64(part) }) }); }
    catch { throw new Error("You need internet to do this. Check your connection and try again."); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.s) throw new Error(j.error || "Couldn't reach E-Pandu. Try again in a moment.");
    return j.s;
  };
}

export function createKeyring({ sb, userId, store = deviceStore(), pin = pinService("/api/e2ee-pin") }) {
  let me = null; // { privateKey, key_id, public_key }
  const keys = new Map(); // "conv#version" -> raw chat key

  async function myRecord() {
    const { data, error } = await sb.from("user_keys").select("*").eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return data;
  }
  async function open(conv, version) {
    const id = `${conv}#${version}`;
    if (keys.has(id)) return keys.get(id);
    const { data, error } = await sb.from("chat_keys").select("sealed").eq("conv", conv).eq("version", version).eq("user_id", userId).eq("key_id", me.key_id).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const raw = await E.openChatKey(data.sealed, me.privateKey, conv, version);
    keys.set(id, raw);
    return raw;
  }
  async function state(conv) {
    const { data, error } = await sb.rpc("chat_key_state", { p_conv: conv });
    if (error) throw error;
    return data || [];
  }
  async function shareWith(conv, version, raw, members) {
    const rows = await Promise.all(members.filter((m) => m.public_key).map(async (m) => ({
      conv, version, user_id: m.user_id, key_id: m.key_id, sealed: await E.sealChatKey(raw, m.public_key, conv, version),
    })));
    if (!rows.length) return;
    const { error } = await sb.from("chat_keys").upsert(rows, { onConflict: "conv,version,user_id,key_id", ignoreDuplicates: true });
    if (error) throw error;
  }
  // The key to send with: the current version if this device can open it and nobody who left still holds it;
  // otherwise a new version for everyone in the chat now.
  async function sendKey(conv) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const rows = await state(conv);
      const version = rows[0]?.current_version || 0;
      const members = rows.filter((r) => r.is_member);
      const someoneLeft = rows.some((r) => !r.is_member);
      const raw = version && !someoneLeft ? await open(conv, version).catch(() => null) : null;
      if (raw) {
        await shareWith(conv, version, raw, members.filter((m) => !m.has_current)).catch(() => {});
        return { version, raw };
      }
      const next = version + 1, fresh = E.newChatKey();
      const withKeys = members.filter((m) => m.public_key);
      if (!withKeys.some((m) => m.user_id === userId)) withKeys.push({ user_id: userId, key_id: me.key_id, public_key: me.public_key });
      const sealed = await Promise.all(withKeys.map(async (m) => ({ conv, version: next, user_id: m.user_id, key_id: m.key_id, sealed: await E.sealChatKey(fresh, m.public_key, conv, next) })));
      const { error } = await sb.from("chat_keys").insert(sealed);
      if (!error) { keys.set(`${conv}#${next}`, fresh); return { version: next, raw: fresh }; }
      if (error.code !== "23505") throw error; // Someone else made the new version at the same moment: use theirs.
    }
    throw new Error("Couldn't set up the encryption key for this chat. Try again.");
  }

  return {
    get ready() { return !!me; },
    // "ready": this device can read and send. "setup": this person has never set up encrypted chat.
    // "recover": they have, on another device or before a sign-out, so this device needs their PIN.
    async status() {
      if (me) return "ready";
      const row = await myRecord();
      const local = await store.get(userId).catch(() => null);
      if (!row) { if (local) await store.del(userId).catch(() => {}); return "setup"; }
      if (local?.key_id === row.key_id) { me = local; return "ready"; }
      return "recover";
    },
    // Makes this person's keys, sealed with their new PIN. Also used to start over after a forgotten PIN.
    async setup(newPin) {
      if (!E.validPin(newPin)) throw new Error("Use exactly 6 digits for your PIN.");
      const salt = E.newSalt(), part = await E.pinPart(newPin, salt);
      const serverPart = await pin(sb, "setup", part);
      const { privateKey, record } = await E.createIdentity(await E.sealingKey(part, serverPart), salt);
      const { error } = await sb.from("user_keys").upsert({ user_id: userId, ...record, updated_at: new Date().toISOString() });
      if (error) throw error;
      me = { privateKey, key_id: record.key_id, public_key: record.public_key };
      keys.clear();
      await store.set(userId, me).catch(() => {});
    },
    async recover(enteredPin) {
      if (!E.validPin(enteredPin)) throw new Error("Your PIN is 6 digits.");
      const row = await myRecord();
      if (!row) throw new Error("Encrypted chat isn't set up for this account yet.");
      const part = await E.pinPart(enteredPin, row.salt, row.rounds);
      const serverPart = await pin(sb, "unlock", part);
      const privateKey = await E.unlockIdentity(row, await E.sealingKey(part, serverPart));
      me = { privateKey, key_id: row.key_id, public_key: row.public_key };
      keys.clear();
      await store.set(userId, me).catch(() => {});
    },
    // Signing out removes the key from this device; signing in again needs the PIN.
    async forget() { me = null; keys.clear(); await store.del(userId).catch(() => {}); },
    // Plain text of a message, or null when this device can't open it yet. Old messages sent before
    // encryption are returned as they are.
    async decrypt(body, conv) {
      if (!E.isEncrypted(body)) return body;
      if (!me) return null;
      try { const raw = await open(conv, E.encryptedVersion(body)); return raw ? await E.decryptMessage(body, raw, conv) : null; }
      catch { return null; }
    },
    async encrypt(text, conv) {
      if (!me) throw new Error("Unlock encrypted chat on this device first.");
      const { version, raw } = await sendKey(conv);
      return E.encryptMessage(text, raw, conv, version);
    },
    // Shares current chat keys with members who joined or reset their keys since. Returns how many chats it helped.
    async shareAll() {
      if (!me) return 0;
      const { data, error } = await sb.rpc("my_chat_key_todo");
      if (error) return 0;
      let n = 0;
      for (const { conv } of data || []) {
        try {
          const rows = await state(conv);
          const version = rows[0]?.current_version;
          const raw = version && (await open(conv, version));
          if (raw) { await shareWith(conv, version, raw, rows.filter((r) => r.is_member && !r.has_current)); n++; }
        } catch { /* try again on the next sync */ }
      }
      return n;
    },
  };
}
