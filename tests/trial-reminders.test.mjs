import assert from "node:assert/strict";
import { test } from "node:test";
import reminders, { parseSender, reminderEmail } from "../api/trial-reminders.js";

test("trial reminder authenticates the job and sends the charge and cancellation details once", async (t) => {
  const env = { CRON_SECRET: "fixture-cron", BREVO_API_KEY: "fixture-mail", BILLING_EMAIL_FROM: "E-Pandu <billing@example.com>",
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
  let checks = 0;
  let marked = false;
  let keyWorks = true;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    if (target.hostname === "api.brevo.com") {
      assert.equal(options.headers["api-key"], "fixture-mail");
      if (target.pathname === "/v3/smtp/statistics/aggregatedReport") {
        checks++;
        return keyWorks ? Response.json({ requests: 0 }) : Response.json({ code: "unauthorized" }, { status: 401 });
      }
      assert.equal(target.pathname, "/v3/smtp/email");
      assert.equal(options.method, "POST");
      const email = JSON.parse(options.body);
      assert.deepEqual(email.sender, { name: "E-Pandu", email: "billing@example.com" });
      assert.deepEqual(email.to, [{ email: teacher.email }]);
      // This teacher hasn't subscribed, so there's no card: the email says nothing is charged.
      assert.match(email.textContent, /nothing is charged/);
      assert.match(email.textContent, /Subscribe/);
      assert.doesNotMatch(email.textContent, /card/);
      sent++;
      return Response.json({ messageId: "<email-id@smtp-relay.mailin.fr>" }, { status: 201 });
    }
    assert.equal(target.pathname, "/rest/v1/teachers");
    if (options.method === "PATCH") {
      assert.equal(target.searchParams.get("id"), `eq.${teacher.id}`);
      assert.ok(JSON.parse(options.body).trial_reminder_sent_at);
      marked = true;
      return new Response(null, { status: 204 });
    }
    assert.equal(target.searchParams.get("polar_trial_cancels"), "eq.false");
    // Every free trial gets a reminder, except complimentary accounts and cancelled subscriptions.
    assert.equal(target.searchParams.get("polar_customer_id"), null);
    assert.equal(target.searchParams.get("complimentary"), "eq.false");
    assert.match(target.searchParams.get("select"), /polar_trial_ends/);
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
  assert.equal(checks, 0);
  assert.equal(await run("Bearer fixture-cron"), 200);
  assert.equal(await run("Bearer fixture-cron"), 200);
  assert.equal(sent, 1);
  // The key is used on every daily run, even when nobody needs a reminder, so Brevo doesn't expire it.
  assert.equal(checks, 2);
  // An expired or wrong key is reported and no email is attempted.
  keyWorks = false;
  marked = false;
  assert.equal(await run("Bearer fixture-cron"), 502);
  assert.equal(sent, 1);
});

test("billing sender accepts a name with an address or a plain address", () => {
  assert.deepEqual(parseSender("E-Pandu <me@gmail.com>"), { name: "E-Pandu", email: "me@gmail.com" });
  assert.deepEqual(parseSender('"E-Pandu Billing" <me@gmail.com>'), { name: "E-Pandu Billing", email: "me@gmail.com" });
  assert.deepEqual(parseSender("me@gmail.com"), { name: "E-Pandu", email: "me@gmail.com" });
  assert.equal(parseSender(""), null);
  assert.equal(parseSender("E-Pandu"), null);
});

test("reminder says a card will be charged only when the teacher subscribed during the trial", () => {
  const now = new Date("2026-12-04T00:00:00Z");
  const trialEnds = "2026-12-10T08:00:00Z";
  const noCard = reminderEmail({ trial_ends: trialEnds, polar_trial_ends: null }, now);
  assert.equal(noCard.charged, false);
  assert.match(noCard.text, /December 10, 2026/);
  assert.match(noCard.text, /nothing is charged/);
  assert.match(noCard.text, /first payment is still on December 10, 2026/);
  const card = reminderEmail({ trial_ends: trialEnds, polar_trial_ends: "2026-12-11T00:00:00Z" }, now);
  assert.equal(card.charged, true);
  assert.match(card.text, /automatically charge ₱299/);
  assert.match(card.text, /December 11, 2026/);
  assert.match(card.text, /cancel before the charge/);
});
