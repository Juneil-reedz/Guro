// End-to-end encryption: the crypto itself, and a teacher and two students using it through a pretend server
// that follows the same rules as the database (supabase/schema.sql).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as E from "../src/shared/e2ee.js";
import { createKeyring } from "../src/shared/keyring.js";

// The server's part of the sealing key, as api/e2ee-pin.js makes it (tested on its own in e2ee-pin.test.mjs).
import { createHmac } from "node:crypto";
const PEPPER = "test-pepper-0123456789abcdef0123456789";
function pinServer() {
  const guards = new Map();
  const mac = (label, uid, part) => createHmac("sha256", PEPPER).update(`${label}|${uid}|${E.b64(part)}`).digest("base64");
  return (uid) => async (_sb, action, part) => {
    if (action === "setup") { guards.set(uid, { verifier: mac("verify", uid, part), attempts: 0 }); return mac("unlock", uid, part); }
    const g = guards.get(uid);
    if (!g) throw new Error("Encrypted chat isn't set up for this account yet.");
    if (g.attempts >= 10) throw new Error("Too many wrong PINs.");
    if (g.verifier !== mac("verify", uid, part)) { g.attempts++; throw new Error("That PIN is wrong."); }
    g.attempts = 0; return mac("unlock", uid, part);
  };
}

test("a PIN is exactly six digits", () => {
  assert.ok(E.validPin("012345"));
  for (const bad of ["12345", "1234567", "12a456", "", null]) assert.ok(!E.validPin(bad));
});

test("a private key opens only with the PIN and the server's part together", async () => {
  const salt = E.newSalt(), part = await E.pinPart("482915", salt);
  const server = "c2VydmVyIHBhcnQgZm9yIHRoaXMgcGVyc29uIDAwMDA=";
  const { record } = await E.createIdentity(await E.sealingKey(part, server), salt);
  assert.ok(!record.sealed_private.includes("482915"));
  await E.unlockIdentity(record, await E.sealingKey(await E.pinPart("482915", salt), server));
  await assert.rejects(E.unlockIdentity(record, await E.sealingKey(await E.pinPart("482916", salt), server)), /doesn't match/);
  // The right PIN without the server's part (someone with only the database) doesn't open it.
  await assert.rejects(E.unlockIdentity(record, await E.sealingKey(part, "b3RoZXIgc2VydmVyIHBhcnQgMDAwMDAwMDAwMDAwMDA=")), /doesn't match/);
});

test("chat keys and messages open only for the right person and the right chat", async () => {
  const anyKey = async () => E.createIdentity(await E.sealingKey(await E.pinPart("111111", E.newSalt()), "c2VydmVyIHBhcnQgZm9yIHRoaXMgcGVyc29uIDAwMDA="), E.newSalt());
  const alice = await anyKey(), eve = await anyKey();
  const conv = "c:11111111-1111-1111-1111-111111111111", other = "c:22222222-2222-2222-2222-222222222222";
  const raw = E.newChatKey();
  const sealed = await E.sealChatKey(raw, alice.record.public_key, conv, 1);
  assert.deepEqual(await E.openChatKey(sealed, alice.privateKey, conv, 1), raw);
  await assert.rejects(E.openChatKey(sealed, eve.privateKey, conv, 1));
  await assert.rejects(E.openChatKey(sealed, alice.privateKey, other, 1));
  const body = await E.encryptMessage("Quiz bukas po? 📚", raw, conv, 1);
  assert.ok(E.isEncrypted(body) && !body.includes("Quiz"));
  assert.equal(E.encryptedVersion(body), 1);
  assert.equal(await E.decryptMessage(body, raw, conv), "Quiz bukas po? 📚");
  await assert.rejects(E.decryptMessage(body, raw, other));
  await assert.rejects(E.decryptMessage(body, E.newChatKey(), conv));
});

// ---------- a pretend server with the database's rules ----------
function server(members) {
  const db = { user_keys: [], chat_keys: [] };
  const isMember = (conv, uid) => (members[conv] || []).includes(uid);
  const rpc = {
    chat_key_state(uid, { p_conv }) {
      if (!isMember(p_conv, uid)) return { error: { message: "You're not in this chat." } };
      const v = Math.max(0, ...db.chat_keys.filter((k) => k.conv === p_conv).map((k) => k.version));
      const rows = members[p_conv].map((m) => { const uk = db.user_keys.find((k) => k.user_id === m); return { user_id: m, public_key: uk?.public_key || null, key_id: uk?.key_id || null, current_version: v, has_current: !!uk && db.chat_keys.some((k) => k.conv === p_conv && k.version === v && k.user_id === m && k.key_id === uk.key_id), is_member: true }; });
      const left = [...new Set(db.chat_keys.filter((k) => k.conv === p_conv && k.version === v && !members[p_conv].includes(k.user_id)).map((k) => k.user_id))];
      return { data: [...rows, ...left.map((u) => ({ user_id: u, public_key: null, key_id: null, current_version: v, has_current: true, is_member: false }))] };
    },
    my_chat_key_todo(uid) {
      const data = Object.keys(members).filter((conv) => members[conv].includes(uid)).filter((conv) => {
        const v = Math.max(0, ...db.chat_keys.filter((k) => k.conv === conv).map((k) => k.version));
        const mine = db.user_keys.find((k) => k.user_id === uid);
        if (!v || !mine || !db.chat_keys.some((k) => k.conv === conv && k.version === v && k.user_id === uid && k.key_id === mine.key_id)) return false;
        return members[conv].some((m) => { const uk = db.user_keys.find((k) => k.user_id === m); return uk && !db.chat_keys.some((k) => k.conv === conv && k.version === v && k.user_id === m && k.key_id === uk.key_id); });
      }).map((conv) => ({ conv }));
      return { data };
    },
  };
  // A small stand-in for the Supabase client, signed in as one person.
  const client = (uid) => ({
    rpc: async (name, args) => rpc[name](uid, args),
    from(table) {
      const filters = [];
      const q = {
        select() { return q; },
        eq(col, val) { filters.push([col, val]); return q; },
        async maybeSingle() {
          const rows = db[table].filter((r) => (table === "user_keys" ? r.user_id === uid : r.user_id === uid) && filters.every(([c, v]) => r[c] === v));
          return { data: rows[0] || null, error: null };
        },
        async upsert(rows, opts = {}) {
          for (const r of [].concat(rows)) {
            if (table === "user_keys") { if (r.user_id !== uid) return { error: { message: "not yours" } }; db.user_keys = db.user_keys.filter((k) => k.user_id !== uid).concat(r); continue; }
            const err = allowKey(uid, r); if (err) return { error: err };
            const dup = db.chat_keys.some((k) => k.conv === r.conv && k.version === r.version && k.user_id === r.user_id && k.key_id === r.key_id);
            if (dup && opts.ignoreDuplicates) continue;
            if (dup) return { error: { code: "23505" } };
            db.chat_keys.push({ ...r, created_by: uid });
          }
          return { error: null };
        },
        async insert(rows) {
          for (const r of rows) { const err = allowKey(uid, r); if (err) return { error: err }; if (db.chat_keys.some((k) => k.conv === r.conv && k.version === r.version && k.user_id === r.user_id && k.key_id === r.key_id)) return { error: { code: "23505" } }; }
          for (const r of rows) db.chat_keys.push({ ...r, created_by: uid });
          return { error: null };
        },
      };
      return q;
    },
  });
  const allowKey = (uid, r) => (isMember(r.conv, uid) && isMember(r.conv, r.user_id) && db.user_keys.some((k) => k.user_id === r.user_id && k.key_id === r.key_id) ? null : { code: "42501", message: "row-level security" });
  return { db, client };
}
const memory = () => { const m = new Map(); return { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k) }; };

test("a class chat stays readable for members, through new members, leavers and a new device", async () => {
  const conv = "c:33333333-3333-3333-3333-333333333333";
  const members = { [conv]: ["teacher", "bea", "mark"] };
  const { db, client } = server(members);
  const pins = pinServer();
  const ring = (u, store = memory()) => createKeyring({ sb: client(u), userId: u, store, pin: pins(u) });
  const bea = ring("bea"), teacher = ring("teacher"), mark = ring("mark");

  assert.equal(await bea.status(), "setup");
  await assert.rejects(bea.setup("12345"), /6 digits/);
  await bea.setup("482915");
  assert.equal(await bea.status(), "ready");
  assert.ok(!JSON.stringify(db.user_keys).includes("482915"));

  // Bea writes first: only she has a key so far.
  const m1 = await bea.encrypt("Hello class", conv);
  assert.ok(!m1.includes("Hello") && !JSON.stringify(db).includes("Hello"));
  assert.equal(await bea.decrypt(m1, conv), "Hello class");

  // The teacher sets up after; Bea's app shares the key with them.
  await teacher.setup("135790");
  assert.equal(await teacher.decrypt(m1, conv), null);
  assert.equal(await bea.shareAll(), 1);
  assert.equal(await teacher.decrypt(m1, conv), "Hello class");

  // Mark sets up; the teacher's sync shares the key, and Mark can read and reply in the same version.
  await mark.setup("246802");
  assert.equal(await teacher.shareAll(), 1);
  assert.equal(await mark.decrypt(m1, conv), "Hello class");
  const m2 = await mark.encrypt("Hi po!", conv);
  assert.equal(E.encryptedVersion(m2), 1);
  assert.equal(await teacher.decrypt(m2, conv), "Hi po!");

  // Mark leaves the class: the next message uses a new version Mark never gets.
  members[conv] = ["teacher", "bea"];
  const m3 = await teacher.encrypt("Quiz on Friday", conv);
  assert.equal(E.encryptedVersion(m3), 2);
  assert.equal(await bea.decrypt(m3, conv), "Quiz on Friday");
  assert.equal(await mark.decrypt(m3, conv), null);
  assert.ok(!db.chat_keys.some((k) => k.version === 2 && k.user_id === "mark"));

  // Bea signs in on a new phone: she needs her PIN, then her history is back.
  const beaPhone = ring("bea");
  assert.equal(await beaPhone.status(), "recover");
  await assert.rejects(beaPhone.recover("000000"), /PIN is wrong/);
  await assert.rejects(beaPhone.recover("1234"), /6 digits/);
  await beaPhone.recover("482915");
  assert.equal(await beaPhone.decrypt(m1, conv), "Hello class");
  assert.equal(await beaPhone.decrypt(m3, conv), "Quiz on Friday");

  // Messages sent before encryption still show.
  assert.equal(await beaPhone.decrypt("An old plain message", conv), "An old plain message");

  // If Bea forgets her PIN and starts over, old messages stay locked for her, and the chat recovers:
  // another member shares the current key to her new key.
  const fresh = ring("bea");
  await fresh.setup("909090");
  assert.equal(await fresh.decrypt(m3, conv), null);
  await teacher.shareAll();
  assert.equal(await fresh.decrypt(m3, conv), "Quiz on Friday");
  assert.equal(await fresh.decrypt(m1, conv), null);
});
