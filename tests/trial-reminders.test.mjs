import assert from "node:assert/strict";
import { test } from "node:test";
import reminders from "../api/trial-reminders.js";

test("trial reminder authenticates the job and sends the charge and cancellation details once", async (t) => {
  const env = { CRON_SECRET: "fixture-cron", RESEND_API_KEY: "fixture-mail", BILLING_EMAIL_FROM: "billing@example.com",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service", POLAR_ENV: "production" };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const teacher = { id: "test-teacher", email: "teacher@example.com", trial_started_at: "2026-12-01T00:00:00Z",
    trial_ends: new Date(Date.now() + 6 * 86400_000).toISOString() };
  let sent = 0;
  let marked = false;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    if (target.hostname === "api.resend.com") {
      assert.ok(options.headers["Idempotency-Key"].includes(teacher.id));
      const email = JSON.parse(options.body);
      assert.deepEqual(email.to, [teacher.email]);
      assert.match(email.text, /automatically charge ₱299/);
      assert.match(email.text, /cancel before the charge/);
      sent++;
      return Response.json({ id: "email-id" });
    }
    assert.equal(target.pathname, "/rest/v1/teachers");
    if (options.method === "PATCH") {
      assert.equal(target.searchParams.get("id"), `eq.${teacher.id}`);
      assert.ok(JSON.parse(options.body).trial_reminder_sent_at);
      marked = true;
      return new Response(null, { status: 204 });
    }
    assert.equal(target.searchParams.get("polar_trial_cancels"), "eq.false");
    // Card-free trials from earlier versions and complimentary accounts are never told they will be charged.
    assert.equal(target.searchParams.get("polar_customer_id"), "not.is.null");
    assert.equal(target.searchParams.get("complimentary"), "eq.false");
    assert.equal(target.searchParams.getAll("or").length, 2);
    assert.deepEqual(target.searchParams.getAll("trial_ends").map((cutoff) => cutoff.split(".")[0]), ["gt", "lte"]);
    return Response.json(marked ? [] : [teacher]);
  });
  async function run(authorization) {
    let status;
    await reminders({ method: "GET", headers: { authorization } },
      { setHeader() {}, status(code) { status = code; return this; }, json() {}, end() {} });
    return status;
  }
  assert.equal(await run("Bearer wrong"), 401);
  assert.equal(await run("Bearer fixture-cron"), 200);
  assert.equal(await run("Bearer fixture-cron"), 200);
  assert.equal(sent, 1);
});
