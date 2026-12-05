import { createClient } from "@supabase/supabase-js";
import { PRICE_MONTHLY, STUDENT_SITE, LIVE_SUPABASE_URL } from "../src/shared/config.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { POLAR_ACCESS_TOKEN: token, POLAR_TEACHER_PRODUCT_ID: product, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!token || !product || !key) return res.status(503).json({ error: "Online billing is not configured yet." });
  const bearer = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!bearer) return res.status(401).json({ error: "Sign in to E-Pandu first." });
  const sandbox = process.env.POLAR_ENV === "sandbox";
  const database = process.env.POLAR_SUPABASE_URL || LIVE_SUPABASE_URL;
  const site = sandbox ? process.env.VITE_PANDU_SITE : STUDENT_SITE;
  if (sandbox && (!process.env.POLAR_SUPABASE_URL || !site ||
      new URL(database).origin === new URL(LIVE_SUPABASE_URL).origin ||
      new URL(site).origin === new URL(STUDENT_SITE).origin)) {
    return res.status(503).json({ error: "Sandbox billing requires its own Supabase project and web deployment." });
  }
  const api = sandbox ? "https://sandbox-api.polar.sh" : "https://api.polar.sh";
  const sb = createClient(database, key, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const { data: { user }, error: authError } = await sb.auth.getUser(bearer);
    if (authError || !user) return res.status(401).json({ error: "Sign in to E-Pandu again." });
    const { data: teacher, error } = await sb.from("teachers")
      .select("id,plan,complimentary,trial_started_at,trial_ends,paid_until,polar_paid_until,polar_customer_id").eq("id", user.id).maybeSingle();
    if (error) throw error;
    if (!teacher) return res.status(403).json({ error: "Set up your E-Pandu account before subscribing." });
    if (teacher.complimentary && req.query?.action !== "manage") {
      return res.status(409).json({ error: "Your account already includes student features at no charge." });
    }

    const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
    const state = await fetch(api + "/v1/customers/external/" + encodeURIComponent(user.id) + "/state", { headers });
    if (!state.ok && state.status !== 404) throw new Error("Could not retrieve Polar customer state");
    const customer = state.ok ? await state.json() : null;
    const subscribed = customer?.active_subscriptions?.some((s) => s.product_id === product);
    const manage = req.query?.action === "manage" || subscribed;
    if (manage && !customer) return res.status(404).json({ error: "No Polar billing account was found." });
    // Every teacher gets the 30-day trial at sign-up, without a card. Subscribing during it keeps the remaining
    // free days: Polar holds the first charge until the trial ends (rounded up to whole days, never earlier).
    const trialLeft = teacher.plan !== "free" && teacher.trial_started_at ? Date.parse(teacher.trial_ends) - Date.now() : 0;
    const holdDays = !manage && trialLeft > 0 ? Math.ceil(trialLeft / 86_400_000) : 0;
    if (!manage && Date.parse(teacher.paid_until) > Date.now()) {
      return res.status(409).json({ error: "Your current manually paid period is still active. You can subscribe when it ends." });
    }
    const body = manage ? { external_customer_id: user.id, return_url: site } : {
      products: [product], external_customer_id: user.id, customer_email: user.email,
      currency: "php", allow_trial: holdDays > 0, allow_discount_codes: false,
      ...(holdDays > 0 ? { trial_interval: "day", trial_interval_count: holdDays } : {}),
      success_url: new URL("/api/polar-return", site).href,
    };
    const response = await fetch(api + (manage ? "/v1/customer-sessions/" : "/v1/checkouts/"), {
      method: "POST", headers, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Polar could not start billing");
    const session = await response.json();
    if (!manage) {
      const problems = productProblems(session, product);
      if (problems.length) {
        console.error("Polar product settings:", problems.join("; "));
        return res.status(503).json({ error: `The Polar product needs fixing: ${problems.join("; ")}.` });
      }
    }
    if (holdDays > 0 && (session.active_trial_interval !== "day" || session.active_trial_interval_count !== holdDays || session.is_payment_setup_required !== true)) {
      return res.status(503).json({ error: "Polar couldn't hold your first charge until your free trial ends, so no checkout was opened. You can subscribe when the trial ends." });
    }
    return res.status(200).json({ url: manage ? session.customer_portal_url : session.url });
  } catch (error) {
    console.error("Polar billing:", error.message);
    return res.status(502).json({ error: "Couldn't open Polar billing. Try again in a moment." });
  }
}

// What's wrong with the Polar product for a ₱299 monthly, tax-included subscription, in words for the administrator.
// A new checkout has no tax figured yet (tax_behavior is null until the buyer's country is known), so the price's
// own setting is used then; a price without one follows the organization's default, set to Inclusive in Polar.
export function productProblems(session, productId) {
  const problems = [];
  const prices = session.prices?.[productId] || session.product?.prices || [];
  const price = prices.find((p) => p.price_currency?.toLowerCase() === "php") || prices[0] || session.product_price || {};
  const currency = (session.currency || price.price_currency || "").toLowerCase();
  if (currency !== "php") problems.push(`the price is in ${currency.toUpperCase() || "no currency"}, not PHP`);
  const amount = session.amount ?? price.price_amount;
  if (amount !== PRICE_MONTHLY * 100) problems.push(`the price is ${amount == null ? "not a fixed amount" : (amount / 100).toFixed(2)}, not ${PRICE_MONTHLY}.00`);
  const tax = session.tax_behavior ?? price.tax_behavior ?? null;
  if (tax !== null && tax !== "inclusive") problems.push(`tax behavior is "${tax}"; set it to Inclusive so tax is included in the ₱${PRICE_MONTHLY}`);
  const every = session.product?.recurring_interval, count = session.product?.recurring_interval_count;
  if (every !== "month" || count !== 1) problems.push(every ? `it renews every ${count || 1} ${every}, not every month` : "it isn't a monthly subscription");
  return problems;
}
