import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import webhook from "../api/polar-webhook.js";
import checkout from "../api/polar-checkout.js";

const url = new URL(process.env.POLAR_SUPABASE_URL || "http://127.0.0.1:54321");
assert.equal(url.hostname, "127.0.0.1", "Run this test against local Supabase only");
const { SUPABASE_SERVICE_ROLE_KEY: serverKey, PANDU_LOCAL_PUBLISHABLE_KEY: publicKey } = process.env;
assert.ok(serverKey && publicKey, "Local Supabase keys are required");
const id = randomUUID();
const secret = `fixture-${randomUUID()}`;
const product = `sandbox-pro-${id}`;
Object.assign(process.env, {
  POLAR_ENV: "sandbox", POLAR_SUPABASE_URL: url.origin,
  POLAR_TEACHER_PRODUCT_ID: product, POLAR_WEBHOOK_SECRET: secret, POLAR_WEBHOOK_VERIFY_ONLY: "0",
  POLAR_ACCESS_TOKEN: "local-fixture", VITE_PANDU_SITE: "http://127.0.0.1:4173/",
});
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url.origin, serverKey, options);
const users = [];
function result(response) {
  if (response.error) throw response.error;
  return response.data;
}
async function signedInAccount(role) {
  const email = `pandu-${role}-${id}@example.com`;
  const password = randomUUID();
  const { user } = result(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  users.push(user.id);
  const client = createClient(url.origin, publicKey, options);
  result(await client.auth.signInWithPassword({ email, password }));
  return { client, id: user.id };
}
async function deliver(teacherId, at, subscriptions) {
  const body = Buffer.from(JSON.stringify({ type: "customer.state_changed", timestamp: new Date(at).toISOString(),
    data: { external_id: teacherId, id: `fixture-customer-${id}`, active_subscriptions: subscriptions } }));
  const eventId = randomUUID();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secret).update(`${eventId}.${timestamp}.`).update(body).digest("base64");
  let status;
  await webhook({ method: "POST", headers: { "webhook-id": eventId, "webhook-timestamp": timestamp,
    "webhook-signature": `v1,${signature}` }, async *[Symbol.asyncIterator]() { yield body; } },
  { status(code) { status = code; return this; }, end() {} });
  assert.equal(status, 204);
}

try {
  const teacher = await signedInAccount("teacher");
  result(await teacher.client.rpc("ensure_teacher", { p_name: "Pandu Test Teacher", p_school: "Sandbox" }));
  result(await admin.from("teachers").update({ trial_ends: new Date(0).toISOString() }).eq("id", teacher.id));
  const active = async () => result(await teacher.client.rpc("teacher_active", { t: teacher.id }));
  assert.equal(await active(), false);
  const { session } = result(await teacher.client.auth.getSession());
  const actualFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const target = new URL(input);
    if (target.origin === url.origin) return actualFetch(input, init);
    assert.equal(target.origin, "https://sandbox-api.polar.sh");
    if (target.pathname === `/v1/customers/external/${teacher.id}/state`) return new Response(null, { status: 404 });
    assert.equal(target.pathname, "/v1/checkouts/");
    const request = JSON.parse(init.body);
    assert.equal(request.external_customer_id, teacher.id);
    assert.deepEqual(request.products, [product]);
    assert.equal(request.success_url, "http://127.0.0.1:4173/api/polar-return");
    return Response.json({ currency: "php", amount: 29900,
      product: { recurring_interval: "month", recurring_interval_count: 1 },
      url: "https://sandbox.polar.sh/checkout/local-fixture" });
  };
  try {
    let checkoutStatus;
    let checkoutResult;
    await checkout({ method: "POST", headers: { authorization: `Bearer ${session.access_token}` } },
      { setHeader() {}, status(code) { checkoutStatus = code; return this; }, json(body) { checkoutResult = body; } });
    assert.equal(checkoutStatus, 200, JSON.stringify(checkoutResult));
    assert.equal(checkoutResult.url, "https://sandbox.polar.sh/checkout/local-fixture");
    console.log("PASS: checkout started for the signed-in teacher and used the sandbox return path");
  } finally {
    globalThis.fetch = actualFetch;
  }
  const time = Date.now();
  const subscription = { product_id: product, status: "active", current_period_end: new Date(time + 86400_000).toISOString() };
  await deliver(teacher.id, time, [subscription]);
  assert.equal(await active(), true);
  console.log("PASS: signed subscription event activated the linked teacher in local Supabase");

  const classId = randomUUID();
  const joinCode = id.replaceAll("-", "").slice(0, 8).toUpperCase();
  const rosterId = randomUUID();
  result(await teacher.client.from("classes").insert({ id: classId, title: "Pandu Sandbox Class", join_code: joinCode }));
  result(await teacher.client.from("roster").insert({ id: rosterId, class_id: classId, student_no: "001", name: "Test Student" }));
  const student = await signedInAccount("student");
  const joined = result(await student.client.rpc("join_class", { p_code: joinCode, p_student_no: "001" }));
  assert.equal(joined.class_id, classId);
  assert.equal(joined.approved, false);
  result(await teacher.client.from("roster").update({ approved: true }).eq("id", rosterId));
  assert.equal(result(await student.client.from("classes").select("id").eq("id", classId).single()).id, classId);
  console.log("PASS: teacher published a class and the approved student could read it");

  await deliver(teacher.id, time + 1, [{ ...subscription, cancel_at_period_end: true }]);
  assert.equal(await active(), true);
  await deliver(teacher.id, time + 2, []);
  await deliver(teacher.id, time, [subscription]);
  assert.equal(await active(), false);
  const expiredPublish = await teacher.client.from("classes").insert({
    id: randomUUID(), title: "Expired teacher test", join_code: `${joinCode}X`,
  });
  assert.equal(expiredPublish.error?.code, "42501");
  console.log("PASS: access retained until the paid period ended, and a stale event could not restore it");
} finally {
  for (const user of users.reverse()) result(await admin.auth.admin.deleteUser(user));
}
