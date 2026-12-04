import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { LIVE_SUPABASE_URL } from "../src/shared/config.js";

export const config = { api: { bodyParser: false } };

export function validSignature(body, headers, secret, now = Date.now()) {
  const id = headers["webhook-id"];
  const timestamp = headers["webhook-timestamp"];
  const signatures = headers["webhook-signature"];
  if (typeof id !== "string" || typeof timestamp !== "string" || typeof signatures !== "string" ||
      !/^\d+$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const keys = [Buffer.from(secret, "utf8")];
  const encodedKey = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  try {
    const decodedKey = Buffer.from(atob(encodedKey), "latin1");
    if (decodedKey.length && !decodedKey.equals(keys[0])) keys.push(decodedKey);
  } catch {
    // Polar's legacy secrets may contain characters outside the base64 alphabet.
  }
  const expected = keys.map((key) => createHmac("sha256", key)
    .update(`${id}.${timestamp}.`).update(body).digest());
  return signatures.split(" ").some((signature) => {
    if (!signature.startsWith("v1,")) return false;
    const actual = Buffer.from(signature.slice(3), "base64");
    return expected.some((digest) => actual.length === digest.length && timingSafeEqual(actual, digest));
  });
}

export function paidThrough(subscriptions, product) {
  const dates = subscriptions.filter((s) => s.product_id === product && s.status === "active")
    .map((s) => Date.parse(s.current_period_end)).filter(Number.isFinite);
  return dates.length ? new Date(Math.max(...dates)).toISOString() : null;
}

export function polarTrial(subscriptions, product, observed) {
  const trial = subscriptions.filter((s) => s.product_id === product && s.status === "trialing" && Date.parse(s.trial_end) > Date.parse(observed))
    .sort((a, b) => Date.parse(b.trial_end) - Date.parse(a.trial_end))[0];
  if (!trial) return null;
  const start = Date.parse(trial.trial_start || trial.current_period_start);
  const end = Math.min(Date.parse(trial.trial_end), Date.parse(trial.ends_at) || Infinity);
  if (end <= Date.parse(observed)) return null;
  return { start: Number.isFinite(start) ? new Date(start).toISOString() : observed,
    end: new Date(end).toISOString(), cancels: trial.cancel_at_period_end === true || Boolean(trial.ends_at) };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const { POLAR_WEBHOOK_SECRET: secret, POLAR_TEACHER_PRODUCT_ID: product, SUPABASE_SERVICE_ROLE_KEY: key,
    POLAR_ENV, POLAR_SUPABASE_URL, POLAR_WEBHOOK_VERIFY_ONLY, VERCEL_ENV } = process.env;
  const verifyOnly = POLAR_WEBHOOK_VERIFY_ONLY === "1";
  if (verifyOnly && (POLAR_ENV !== "sandbox" || VERCEL_ENV !== "preview")) return res.status(503).end();
  const database = POLAR_SUPABASE_URL || LIVE_SUPABASE_URL;
  if (!secret || (!verifyOnly && (!product || !key ||
      (POLAR_ENV === "sandbox" && (!POLAR_SUPABASE_URL || new URL(database).origin === new URL(LIVE_SUPABASE_URL).origin))))) return res.status(503).end();
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 1_048_576) return res.status(413).end();
    chunks.push(bytes);
  }
  const body = Buffer.concat(chunks);
  if (!validSignature(body, req.headers, secret)) return res.status(401).end();
  let event;
  try { event = JSON.parse(body.toString("utf8")); }
  catch { return res.status(400).end(); }
  if (!event || typeof event.type !== "string") return res.status(400).end();
  if (verifyOnly) {
    res.setHeader("X-Pandu-Webhook-Mode", "verify-only");
    return res.status(204).end();
  }
  if (event.type !== "customer.state_changed") return res.status(204).end();
  const user = event.data?.external_id;
  if (typeof user !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user)) return res.status(204).end();
  const timestamp = Date.parse(event.timestamp);
  if (!Number.isFinite(timestamp) || !Array.isArray(event.data.active_subscriptions)) return res.status(400).end();
  const observed = new Date(timestamp).toISOString();
  const trial = polarTrial(event.data.active_subscriptions, product, observed);
  const sb = createClient(database, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.rpc("apply_polar_teacher_state", {
    p_teacher: user, p_customer: event.data.id, p_observed: observed,
    p_paid_until: paidThrough(event.data.active_subscriptions, product),
    p_trial_start: trial?.start ?? null, p_trial_end: trial?.end ?? null, p_trial_cancels: trial?.cancels ?? false,
  });
  if (error) {
    console.error("Polar customer state:", error.message);
    return res.status(500).end();
  }
  return res.status(204).end();
}
