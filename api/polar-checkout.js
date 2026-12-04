import { createClient } from "@supabase/supabase-js";
import { PRICE_MONTHLY, TRIAL_DAYS, STUDENT_SITE, LIVE_SUPABASE_URL } from "../src/shared/config.js";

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
  const upgrade = req.query?.action === "upgrade";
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
    const trial = !manage && teacher.plan !== "paid" && !teacher.trial_started_at && !teacher.paid_until && !teacher.polar_paid_until && !teacher.polar_customer_id;
    if (manage && !customer) return res.status(404).json({ error: "No Polar billing account was found." });
    if (trial && !upgrade) return res.status(409).json({ error: "Choose Subscribe in E-Pandu to start your trial." });
    if (!manage && !upgrade && teacher.plan !== "free" && teacher.trial_started_at && Date.parse(teacher.trial_ends) > Date.now()) {
      return res.status(409).json({ error: "Your free trial is active. You can subscribe when it ends." });
    }
    if (!manage && Date.parse(teacher.paid_until) > Date.now()) {
      return res.status(409).json({ error: "Your current manually paid period is still active. You can subscribe when it ends." });
    }
    const body = manage ? { external_customer_id: user.id, return_url: site } : {
      products: [product], external_customer_id: user.id, customer_email: user.email,
      currency: "php", allow_trial: trial, allow_discount_codes: false,
      ...(trial ? { trial_interval: "day", trial_interval_count: TRIAL_DAYS } : {}),
      success_url: new URL("/api/polar-return", site).href,
    };
    const response = await fetch(api + (manage ? "/v1/customer-sessions/" : "/v1/checkouts/"), {
      method: "POST", headers, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Polar could not start billing");
    const session = await response.json();
    if (!manage && (session.currency?.toLowerCase() !== "php" || session.amount !== PRICE_MONTHLY * 100 || session.tax_behavior !== "inclusive" ||
        session.product?.recurring_interval !== "month" || session.product?.recurring_interval_count !== 1)) {
      return res.status(503).json({ error: "The Polar product must be configured at ₱299 per month, tax included." });
    }
    if (trial && (session.active_trial_interval !== "day" || session.active_trial_interval_count !== TRIAL_DAYS || session.is_payment_setup_required !== true)) {
      return res.status(503).json({ error: "Polar couldn't confirm the 30-day trial and card setup. No checkout was opened." });
    }
    return res.status(200).json({ url: manage ? session.customer_portal_url : session.url });
  } catch (error) {
    console.error("Polar billing:", error.message);
    return res.status(502).json({ error: "Couldn't open Polar billing. Try again in a moment." });
  }
}
