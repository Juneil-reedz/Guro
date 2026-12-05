import assert from "node:assert/strict";
import { test } from "node:test";
import checkout, { productProblems } from "../api/polar-checkout.js";

const DAY = 86_400_000;
const USER = "00000000-0000-0000-0000-00000000000a";

function setEnv(t) {
  const env = { POLAR_ACCESS_TOKEN: "fixture-polar", POLAR_TEACHER_PRODUCT_ID: "product-1", SUPABASE_SERVICE_ROLE_KEY: "fixture-service",
    POLAR_ENV: "", POLAR_SUPABASE_URL: "" };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(env)) if (value) process.env[key] = value; else delete process.env[key];
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

// Runs one checkout for a teacher row and returns the HTTP status, the response and the checkout Polar was asked for.
async function run(t, teacher, polarSession = (body) => body) {
  let sent = null;
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const target = new URL(url);
    if (target.pathname === "/auth/v1/user") return Response.json({ id: USER, email: "teacher@example.com", aud: "authenticated" });
    if (target.pathname === "/rest/v1/teachers") return Response.json(teacher);
    if (target.pathname.startsWith("/v1/customers/external/")) return new Response(null, { status: 404 });
    if (target.pathname === "/v1/checkouts/") {
      sent = JSON.parse(options.body);
      const extra = polarSession(sent);
      return Response.json({ url: "https://polar.sh/checkout/x", currency: "php", amount: 29900, tax_behavior: "inclusive",
        product: { recurring_interval: "month", recurring_interval_count: 1 }, ...extra });
    }
    throw new Error("Unexpected request " + url);
  });
  let status, body;
  await checkout({ method: "POST", headers: { authorization: "Bearer user-token" }, query: {} },
    { setHeader() {}, status(code) { status = code; return this; }, json(value) { body = value; return this; }, end() { return this; } });
  t.mock.restoreAll();
  return { status, body, sent };
}

const base = { id: USER, complimentary: false, paid_until: null, polar_paid_until: null, polar_customer_id: null };

test("subscribing during the free trial holds the first charge until the trial ends", async (t) => {
  setEnv(t);
  const trialEnds = new Date(Date.now() + 20.4 * DAY).toISOString();
  const teacher = { ...base, plan: "trial", trial_started_at: new Date(Date.now() - 9.6 * DAY).toISOString(), trial_ends: trialEnds };
  const { status, sent } = await run(t, teacher, (body) => ({
    active_trial_interval: body.trial_interval, active_trial_interval_count: body.trial_interval_count, is_payment_setup_required: true }));
  assert.equal(status, 200);
  assert.equal(sent.allow_trial, true);
  assert.equal(sent.trial_interval, "day");
  // 20.4 days left: rounded up, so the first charge is never before the free trial ends.
  assert.equal(sent.trial_interval_count, 21);
  assert.equal(sent.external_customer_id, USER);
});

test("after the free trial, subscribing charges right away with no second trial", async (t) => {
  setEnv(t);
  const teacher = { ...base, plan: "trial", trial_started_at: new Date(Date.now() - 31 * DAY).toISOString(),
    trial_ends: new Date(Date.now() - DAY).toISOString() };
  const { status, sent } = await run(t, teacher);
  assert.equal(status, 200);
  assert.equal(sent.allow_trial, false);
  assert.equal(sent.trial_interval, undefined);
});

test("a Basic account gets no trial at checkout", async (t) => {
  setEnv(t);
  const { status, sent } = await run(t, { ...base, plan: "free", trial_started_at: null, trial_ends: null });
  assert.equal(status, 200);
  assert.equal(sent.allow_trial, false);
});

test("no checkout opens if Polar won't hold the first charge until the trial ends", async (t) => {
  setEnv(t);
  const teacher = { ...base, plan: "trial", trial_started_at: new Date().toISOString(), trial_ends: new Date(Date.now() + 10 * DAY).toISOString() };
  const { status, body } = await run(t, teacher, () => ({ active_trial_interval: null, active_trial_interval_count: null, is_payment_setup_required: false }));
  assert.equal(status, 503);
  assert.match(body.error, /hold your first charge/);
});

test("complimentary accounts aren't sent to checkout", async (t) => {
  setEnv(t);
  const { status, sent } = await run(t, { ...base, complimentary: true, plan: "free", trial_started_at: null, trial_ends: null });
  assert.equal(status, 409);
  assert.equal(sent, null);
});

test("a new checkout with no tax figured yet opens when the price includes tax or follows the default", async (t) => {
  setEnv(t);
  const teacher = { ...base, plan: "free", trial_started_at: null, trial_ends: null };
  // As Polar answers before the buyer's country is known: tax_behavior null on the checkout.
  for (const priceTax of [null, "inclusive"]) {
    const { status, body } = await run(t, teacher, () => ({ tax_behavior: null, amount: 29900,
      prices: { [process.env.POLAR_TEACHER_PRODUCT_ID]: [{ price_currency: "php", price_amount: 29900, tax_behavior: priceTax }] } }));
    assert.equal(status, 200, JSON.stringify(body));
  }
});

test("a wrong product setting is named in the error", async (t) => {
  setEnv(t);
  const teacher = { ...base, plan: "free", trial_started_at: null, trial_ends: null };
  const { status, body } = await run(t, teacher, () => ({ tax_behavior: null,
    prices: { [process.env.POLAR_TEACHER_PRODUCT_ID]: [{ price_currency: "php", price_amount: 29900, tax_behavior: "exclusive" }] } }));
  assert.equal(status, 503);
  assert.match(body.error, /tax behavior is "exclusive"; set it to Inclusive/);
});

test("each kind of wrong setting is described", () => {
  const ok = { currency: "php", amount: 29900, tax_behavior: null, product: { recurring_interval: "month", recurring_interval_count: 1 } };
  assert.deepEqual(productProblems(ok, "p"), []);
  assert.match(productProblems({ ...ok, currency: "usd" }, "p")[0], /in USD, not PHP/);
  assert.match(productProblems({ ...ok, amount: 49900 }, "p")[0], /499\.00, not 299\.00/);
  assert.match(productProblems({ ...ok, tax_behavior: "exclusive" }, "p")[0], /Inclusive/);
  assert.match(productProblems({ ...ok, product: { recurring_interval: "year", recurring_interval_count: 1 } }, "p")[0], /every 1 year/);
  assert.match(productProblems({ ...ok, product: { recurring_interval: null } }, "p")[0], /isn't a monthly subscription/);
});
