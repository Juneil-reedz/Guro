// The server's PIN guard (api/e2ee-pin.js): gives its part only for the right PIN, and limits wrong tries.
import assert from "node:assert/strict";
import { test } from "node:test";
import handler, { WAIT_AFTER, LOCK_AFTER } from "../api/e2ee-pin.js";

const USER = "00000000-0000-0000-0000-00000000000a";
const part = (n) => Buffer.alloc(32, n).toString("base64");

function setup(t, env = { PIN_PEPPER: "pepper-0123456789abcdef0123456789abcdef", SUPABASE_SERVICE_ROLE_KEY: "service" }) {
  const previous = Object.fromEntries(["PIN_PEPPER", "SUPABASE_SERVICE_ROLE_KEY", "POLAR_SUPABASE_URL"].map((k) => [k, process.env[k]]));
  for (const k of Object.keys(previous)) delete process.env[k];
  Object.assign(process.env, env);
  t.after(() => { for (const [k, v] of Object.entries(previous)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  let guard = null;
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const u = new URL(url), m = options.method || "GET";
    if (u.pathname === "/auth/v1/user") return Response.json({ id: USER, email: "t@x.com", aud: "authenticated" });
    if (u.pathname === "/rest/v1/pin_guards") {
      if (m === "POST") { guard = JSON.parse(options.body); return new Response(null, { status: 201 }); }
      if (m === "PATCH") { guard = { ...guard, ...JSON.parse(options.body) }; return new Response(null, { status: 204 }); }
      return Response.json(guard ? [guard] : []);
    }
    throw new Error("Unexpected request " + url);
  });
  return { guard: () => guard, setGuard: (g) => { guard = g; } };
}
async function call(body, auth = "Bearer token") {
  let status, json;
  await handler({ method: "POST", headers: { authorization: auth }, body }, { setHeader() {}, status(c) { status = c; return this; }, json(j) { json = j; return this; }, end() { return this; } });
  return { status, ...json };
}

test("the right PIN gets the same server part as at setup; the database never sees the PIN's part", async (t) => {
  const s = setup(t);
  const made = await call({ action: "setup", p: part(7) });
  assert.equal(made.status, 200);
  assert.ok(made.s && !JSON.stringify(s.guard()).includes(made.s) && !JSON.stringify(s.guard()).includes(part(7)));
  const again = await call({ action: "unlock", p: part(7) });
  assert.equal(again.status, 200);
  assert.equal(again.s, made.s);
});

test("wrong PINs are counted: a wait after 5, starting over after 10", async (t) => {
  const s = setup(t);
  await call({ action: "setup", p: part(7) });
  for (let i = 1; i < WAIT_AFTER; i++) {
    const r = await call({ action: "unlock", p: part(i + 100) });
    assert.equal(r.status, 403); assert.match(r.error, new RegExp(`${LOCK_AFTER - i} tries left`)); assert.equal(r.s, undefined);
  }
  const fifth = await call({ action: "unlock", p: part(99) });
  assert.match(fifth.error, /Wait 15 minutes/);
  // During the wait even the right PIN is refused, so guesses can't continue.
  const waiting = await call({ action: "unlock", p: part(7) });
  assert.equal(waiting.status, 429); assert.equal(waiting.s, undefined);
  // After the wait, more wrong tries lead to the lock.
  s.setGuard({ ...s.guard(), attempts: LOCK_AFTER - 1, locked_until: null });
  const last = await call({ action: "unlock", p: part(98) });
  assert.match(last.error, /start over/);
  const locked = await call({ action: "unlock", p: part(7) });
  assert.equal(locked.status, 423); assert.equal(locked.s, undefined);
  // Starting over with a new PIN works again.
  assert.equal((await call({ action: "setup", p: part(8) })).status, 200);
  assert.equal((await call({ action: "unlock", p: part(8) })).status, 200);
});

test("a correct PIN resets the count", async (t) => {
  const s = setup(t);
  await call({ action: "setup", p: part(7) });
  await call({ action: "unlock", p: part(1) });
  await call({ action: "unlock", p: part(7) });
  assert.equal(s.guard().attempts, 0);
});

test("refuses without sign-in, bad input, or the server secret", async (t) => {
  setup(t);
  assert.equal((await call({ action: "unlock", p: part(7) }, "")).status, 401);
  assert.equal((await call({ action: "unlock", p: "short" })).status, 400);
  assert.equal((await call({ action: "steal", p: part(7) })).status, 400);
  assert.equal((await call({ action: "unlock", p: part(7) })).status, 404);
});

test("refuses when PIN_PEPPER isn't set", async (t) => {
  setup(t, { SUPABASE_SERVICE_ROLE_KEY: "service" });
  const r = await call({ action: "setup", p: part(7) });
  assert.equal(r.status, 503);
});
