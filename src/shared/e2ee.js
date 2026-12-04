// End-to-end encryption for chats, shared by the teacher app and the student site.
//
// Each person has an ECDH P-256 key pair. The private half is kept on their devices; the only copy online is
// sealed with a key that needs their 6-digit PIN. Each chat has its own AES-256-GCM key. The key is shared
// with every member by sealing it to their public key (ECIES: a one-time ECDH key and HKDF). The server stores
// only sealed keys and scrambled messages, so it can't read what anyone writes.
//
// Chats are named "p:<roster id>" (a teacher and one student), "c:<class id>" (the class chat) and
// "g:<group id>" (a student group chat). A chat's key has versions: a new version is made when someone leaves.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder(), dec = new TextDecoder();
const ECDH = { name: "ECDH", namedCurve: "P-256" };
const PBKDF2_ROUNDS = 210000;
const PREFIX = "e1.";

export const b64 = (bytes) => { let s = ""; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s); };
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const isEncrypted = (body) => typeof body === "string" && body.startsWith(PREFIX);
export const encryptedVersion = (body) => (isEncrypted(body) ? Number(body.split(".")[1]) : 0);

// ---------- the PIN ----------
// People unlock encrypted chat with a 6-digit PIN. A PIN alone is too easy to guess offline, so the key that seals
// the private key mixes two parts: one worked out from the PIN on the device, and one the E-Pandu server gives
// back only for the right PIN (api/e2ee-pin.js). The server's part comes from a secret kept in Vercel, not in
// the database, and the server stops answering after too many wrong PINs.
export const validPin = (pin) => /^\d{6}$/.test(String(pin || ""));
export const newSalt = () => b64(globalThis.crypto.getRandomValues(new Uint8Array(16)));

// The device's part: slow to work out, so guessing PINs costs time even before the server's limit.
export async function pinPart(pin, saltB64, rounds = PBKDF2_ROUNDS) {
  const base = await subtle.importKey("raw", enc.encode(String(pin)), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await subtle.deriveBits({ name: "PBKDF2", salt: unb64(saltB64), iterations: rounds, hash: "SHA-256" }, base, 256));
}
// The key that seals the private key, from both parts.
export async function sealingKey(pinPartBytes, serverPartB64) {
  const both = new Uint8Array([...pinPartBytes, ...unb64(serverPartB64)]);
  return hkdfKey(both, "epandu private key seal", ["encrypt", "decrypt"]);
}
export const ROUNDS = PBKDF2_ROUNDS;

// A short fingerprint of a public key, so the server can tell which of a person's keys a sealed chat key is for.
export async function keyId(publicKeyB64) {
  return b64(await subtle.digest("SHA-256", unb64(publicKeyB64))).slice(0, 22);
}

// ---------- a person's key pair ----------
// Returns the private key to keep on this device and the record to store online (public key, sealed private key).
export async function createIdentity(seal, saltB64) {
  const pair = await subtle.generateKey(ECDH, true, ["deriveBits"]);
  const pub = b64(await subtle.exportKey("spki", pair.publicKey));
  const pkcs8 = await subtle.exportKey("pkcs8", pair.privateKey);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const sealed = await subtle.encrypt({ name: "AES-GCM", iv }, seal, pkcs8);
  const privateKey = await subtle.importKey("pkcs8", pkcs8, ECDH, false, ["deriveBits"]);
  return {
    privateKey,
    record: { public_key: pub, key_id: await keyId(pub), sealed_private: `${b64(iv)}.${b64(sealed)}`, salt: saltB64, rounds: PBKDF2_ROUNDS },
  };
}

// Opens the sealed private key. Throws if the sealing key is wrong.
export async function unlockIdentity(record, seal) {
  const [iv, sealed] = record.sealed_private.split(".");
  let pkcs8;
  try { pkcs8 = await subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, seal, unb64(sealed)); }
  catch { throw new Error("That PIN doesn't match. Check it and try again."); }
  return subtle.importKey("pkcs8", pkcs8, ECDH, false, ["deriveBits"]);
}

// ---------- chat keys ----------
export const newChatKey = () => globalThis.crypto.getRandomValues(new Uint8Array(32));

async function hkdfKey(secretBits, info, usages) {
  const base = await subtle.importKey("raw", secretBits, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode(info) }, base, { name: "AES-GCM", length: 256 }, false, usages);
}

// Seals a chat key to one member's public key. Bound to the chat and version, so it can't be reused elsewhere.
export async function sealChatKey(rawKey, recipientPublicB64, conv, version) {
  const recipient = await subtle.importKey("spki", unb64(recipientPublicB64), ECDH, false, []);
  const once = await subtle.generateKey(ECDH, true, ["deriveBits"]);
  const bits = await subtle.deriveBits({ name: "ECDH", public: recipient }, once.privateKey, 256);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const k = await hkdfKey(bits, `epandu chat key ${conv} ${version}`, ["encrypt"]);
  const sealed = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(conv) }, k, rawKey);
  return `${b64(await subtle.exportKey("spki", once.publicKey))}.${b64(iv)}.${b64(sealed)}`;
}

export async function openChatKey(sealedText, privateKey, conv, version) {
  const [pub, iv, sealed] = sealedText.split(".");
  const once = await subtle.importKey("spki", unb64(pub), ECDH, false, []);
  const bits = await subtle.deriveBits({ name: "ECDH", public: once }, privateKey, 256);
  const k = await hkdfKey(bits, `epandu chat key ${conv} ${version}`, ["decrypt"]);
  return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(conv) }, k, unb64(sealed)));
}

const messageKey = (raw) => subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

// "e1.<version>.<iv>.<ciphertext>". The chat's name is bound in, so a message can't be moved to another chat.
export async function encryptMessage(text, rawKey, conv, version) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const sealed = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(conv) }, await messageKey(rawKey), enc.encode(text));
  return `${PREFIX}${version}.${b64(iv)}.${b64(sealed)}`;
}

export async function decryptMessage(body, rawKey, conv) {
  const [, , iv, sealed] = body.split(".");
  return dec.decode(await subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(conv) }, await messageKey(rawKey), unb64(sealed)));
}
