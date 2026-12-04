import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import webhook, { paidThrough, validSignature } from "../api/polar-webhook.js";

test("Polar checkout events use either supported signing key format", () => {
  const key = Buffer.alloc(32, 42);
  const standardSecret = `whsec_${key.toString("base64")}`;
  const legacySecret = "legacy.test.secret";
  const body = Buffer.from('{"type":"customer.state_changed"}');
  const now = Date.now();
  const timestamp = String(Math.floor(now / 1000));
  const id = "sandbox-event";
  for (const [secret, signingKey] of [[standardSecret, key], [legacySecret, legacySecret]]) {
    const signature = createHmac("sha256", signingKey).update(`${id}.${timestamp}.`).update(body).digest("base64");
    const headers = { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` };
    assert.equal(validSignature(body, headers, secret, now), true);
    assert.equal(validSignature(Buffer.from("{}"), headers, secret, now), false);
    assert.equal(validSignature(body, headers, secret, now + 301_000), false);
  }
});

test("only the matching active product grants access through its paid period", () => {
  const periodEnd = "2027-01-03T00:00:00.000Z";
  const active = { product_id: "teacher-pro", status: "active", current_period_end: periodEnd };
  assert.equal(paidThrough([{ ...active, cancel_at_period_end: true }], "teacher-pro"), periodEnd);
  assert.equal(paidThrough([{ ...active, status: "canceled" }], "teacher-pro"), null);
  assert.equal(paidThrough([{ ...active, status: "past_due" }], "teacher-pro"), null);
  assert.equal(paidThrough([active], "another-product"), null);
  assert.equal(paidThrough([], "teacher-pro"), null);
});

test("signed sandbox events update the linked teacher and clear access when the subscription ends", async (t) => {
  const secret = "local-test.secret";
  const product = "teacher-pro";
  const teacher = "d4ff3981-182d-4d4d-bdf9-c5837cffc75e";
  const periodEnd = "2027-01-03T00:00:00.000Z";
  const env = {
    POLAR_ENV: "sandbox", POLAR_SUPABASE_URL: "http://127.0.0.1:54321",
    POLAR_WEBHOOK_SECRET: secret, POLAR_TEACHER_PRODUCT_ID: product,
    SUPABASE_SERVICE_ROLE_KEY: "test-key", POLAR_WEBHOOK_VERIFY_ONLY: "0",
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, env.POLAR_SUPABASE_URL);
    assert.equal(target.pathname, "/rest/v1/rpc/apply_polar_teacher_state");
    assert.equal(options.method, "POST");
    const write = JSON.parse(options.body);
    assert.equal(write.p_teacher, teacher);
    writes.push(write);
    return new Response(null, { status: 204 });
  });
  const original = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const writes = [];
  const timestamp = String(Math.floor(Date.now() / 1000));
  async function deliver(id, subscriptions) {
    const body = Buffer.from(JSON.stringify({ type: "customer.state_changed", timestamp: new Date().toISOString(),
      data: { id: "polar-test-customer", external_id: teacher, active_subscriptions: subscriptions } }));
    const signature = createHmac("sha256", secret).update(`${id}.${timestamp}.`).update(body).digest("base64");
    const request = {
      method: "POST",
      headers: { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` },
      async *[Symbol.asyncIterator]() { yield body; },
    };
    let status;
    await webhook(request, { status(code) { status = code; return this; }, end() {} });
    return status;
  }
  const trialStart = new Date().toISOString();
  const trialEnd = new Date(Date.now() + 30 * 86400_000).toISOString();
  assert.equal(await deliver("trial", [{ product_id: product, status: "trialing", trial_start: trialStart, trial_end: trialEnd }]), 204);
  assert.equal(await deliver("activation", [{ product_id: product, status: "active", current_period_end: periodEnd }]), 204);
  assert.equal(await deliver("expiration", []), 204);
  assert.deepEqual(writes.map((write) => write.p_paid_until), [null, periodEnd, null]);
  assert.deepEqual(writes.map((write) => write.p_trial_end), [trialEnd, null, null]);
});
