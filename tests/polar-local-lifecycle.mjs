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
    data: { external_id: teacherId, id: `fixture-customer-${teacherId}`, active_subscriptions: subscriptions } }));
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
    assert.equal(request.allow_trial, true);
    assert.equal(request.trial_interval, "day");
    assert.equal(request.trial_interval_count, 30);
    return Response.json({ currency: "php", amount: 29900, tax_behavior: "inclusive",
      product: { recurring_interval: "month", recurring_interval_count: 1 },
      active_trial_interval: "day", active_trial_interval_count: 30, is_payment_setup_required: true,
      url: "https://sandbox.polar.sh/checkout/local-fixture" });
  };
  try {
    let checkoutStatus;
    let checkoutResult;
    const request = { method: "POST", headers: { authorization: `Bearer ${session.access_token}` } };
    const response = { setHeader() {}, status(code) { checkoutStatus = code; return this; }, json(body) { checkoutResult = body; } };
    await checkout(request, response);
    assert.equal(checkoutStatus, 409);
    await checkout({ ...request, query: { action: "upgrade" } }, response);
    assert.equal(checkoutStatus, 200, JSON.stringify(checkoutResult));
    assert.equal(checkoutResult.url, "https://sandbox.polar.sh/checkout/local-fixture");
    console.log("PASS: checkout started for the signed-in teacher and used the sandbox return path");
  } finally {
    globalThis.fetch = actualFetch;
  }
  assert.equal(await active(), false);
  const time = Date.now();
  const trial = { product_id: product, status: "trialing", trial_start: new Date(time).toISOString(), trial_end: new Date(time + 30 * 86400_000).toISOString() };
  await deliver(teacher.id, time, [trial]);
  assert.equal(await active(), true);
  await deliver(teacher.id, time + 1, [{ ...trial, cancel_at_period_end: true }]);
  const trialState = result(await teacher.client.from("teachers").select("trial_started_at,trial_ends,polar_trial_cancels,polar_paid_until").eq("id", teacher.id).single());
  assert.equal(Date.parse(trialState.trial_started_at), time);
  assert.equal(Date.parse(trialState.trial_ends), Date.parse(trial.trial_end));
  assert.equal(trialState.polar_trial_cancels, true);
  assert.equal(trialState.polar_paid_until, null);
  await deliver(teacher.id, time + 2, []);
  assert.equal(await active(), false);
  console.log("PASS: signup stayed Basic, Polar activated the trial, and cancellation removed trial access at expiry");
  const afterTrial = time + 3;
  const subscription = { product_id: product, status: "active", current_period_end: new Date(time + 86400_000).toISOString() };
  await deliver(teacher.id, afterTrial, [subscription]);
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

  const otherTeacher = await signedInAccount("teacher-two");
  result(await otherTeacher.client.rpc("ensure_teacher", { p_name: "Second Test Teacher", p_school: "Sandbox" }));
  result(await admin.from("teachers").update({ trial_ends: new Date(0).toISOString() }).eq("id", otherTeacher.id));
  await deliver(otherTeacher.id, time, [subscription]);
  const otherClass = randomUUID();
  const otherRoster = randomUUID();
  const otherCode = `${joinCode}B`;
  result(await otherTeacher.client.from("classes").insert({ id: otherClass, title: "Second Teacher Class", join_code: otherCode }));
  result(await otherTeacher.client.from("roster").insert({ id: otherRoster, class_id: otherClass, student_no: "001", name: "Test Student" }));
  result(await student.client.rpc("join_class", { p_code: otherCode, p_student_no: "001" }));
  result(await otherTeacher.client.from("roster").update({ approved: true }).eq("id", otherRoster));

  const renewed = { ...subscription, current_period_end: new Date(time + 31 * 86400_000).toISOString() };
  const paidUntil = async () => result(await teacher.client.from("teachers").select("polar_paid_until").eq("id", teacher.id).single()).polar_paid_until;
  await deliver(teacher.id, afterTrial + 1, [renewed]);
  assert.equal(Date.parse(await paidUntil()), Date.parse(renewed.current_period_end));
  assert.equal(await active(), true);
  assert.equal(result(await student.client.from("classes").select("id").eq("id", classId).single()).id, classId);
  console.log("PASS: renewal advanced the paid-through date without interrupting class access");

  await deliver(teacher.id, afterTrial + 2, [{ ...renewed, cancel_at_period_end: true }]);
  assert.equal(await active(), true);
  await deliver(teacher.id, afterTrial + 3, []);
  await deliver(teacher.id, time, [subscription]);
  assert.equal(await active(), false);
  const expiredPublish = await teacher.client.from("classes").insert({
    id: randomUUID(), title: "Expired teacher test", join_code: `${joinCode}X`,
  });
  assert.equal(expiredPublish.error?.code, "42501");
  assert.deepEqual(result(await student.client.from("classes").select("id").eq("id", classId)), []);
  assert.equal(result(await student.client.from("classes").select("id").eq("id", otherClass).single()).id, otherClass);
  console.log("PASS: one expired teacher hid only their own class from the shared student");
  console.log("PASS: access retained until the paid period ended, and a stale event could not restore it");
  const resumed = { ...renewed, current_period_end: new Date(time + 61 * 86400_000).toISOString() };
  await deliver(teacher.id, afterTrial + 4, [resumed]);
  assert.equal(Date.parse(await paidUntil()), Date.parse(resumed.current_period_end));
  assert.equal(await active(), true);
  assert.equal(result(await student.client.from("classes").select("id").eq("id", classId).single()).id, classId);
  console.log("PASS: a new paid event restored Pro and the previously published class");

  const materialPath = `${classId}/test-material.txt`;
  const materials = teacher.client.storage.from("materials");
  result(await materials.upload(materialPath, "Synthetic class material", { contentType: "text/plain" }));
  result(await teacher.client.from("classes").update({ archived: true }).eq("id", classId));
  assert.deepEqual(result(await student.client.from("classes").select("id").eq("id", classId)), []);
  assert.ok(result(await materials.list(classId)).some((entry) => entry.name === "test-material.txt"));
  result(await materials.remove([materialPath]));
  assert.deepEqual(result(await materials.list(classId)), []);
  const deleted = result(await teacher.client.from("classes").delete().eq("id", classId).eq("teacher_id", teacher.id).select("id").single());
  assert.equal(deleted.id, classId);
  assert.deepEqual(result(await admin.from("roster").select("id").eq("class_id", classId)), []);
  assert.equal(result(await student.client.from("classes").select("id").eq("id", otherClass).single()).id, otherClass);
  console.log("PASS: archive hid the class, and permanent online deletion removed its roster without affecting the other teacher");
} finally {
  for (const user of users.reverse()) result(await admin.auth.admin.deleteUser(user));
}
