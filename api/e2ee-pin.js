// The server's part of unlocking encrypted chat with a 6-digit PIN (see src/shared/e2ee.js).
//
// A 6-digit PIN has only a million possibilities, so on its own anyone with a copy of the database could try them
// all. Here the sealing key also needs a part this function gives back only for the right PIN. That part comes
// from PIN_PEPPER, a secret kept in Vercel and never in the database, and wrong PINs are counted: after 5 the
// person waits 15 minutes, and after 10 they must start over with a new PIN.
//
// The device never sends the PIN itself, only a slow-to-compute value made from it.
//
// Needs these in Vercel → Settings → Environment Variables:
//   PIN_PEPPER                 a long random secret (at least 32 characters). Never change it: PINs stop working.
//   SUPABASE_SERVICE_ROLE_KEY  the secret key from Supabase → Project Settings → API Keys
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { LIVE_SUPABASE_URL } from "../src/shared/config.js";

export const WAIT_AFTER = 5, LOCK_AFTER = 10, WAIT_MINUTES = 15;

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { PIN_PEPPER: pepper, SUPABASE_SERVICE_ROLE_KEY: key, POLAR_SUPABASE_URL } = process.env;
  if (!pepper || pepper.length < 32 || !key) return res.status(503).json({ error: "Encrypted chat isn't set up on the server yet." });
  const bearer = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!bearer) return res.status(401).json({ error: "Sign in to E-Pandu first." });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const part = typeof body.p === "string" ? body.p : "";
  if (!["setup", "unlock"].includes(body.action) || !/^[A-Za-z0-9+/]{43}=$/.test(part)) return res.status(400).json({ error: "Something went wrong. Try again." });

  const sb = createClient(POLAR_SUPABASE_URL || LIVE_SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await sb.auth.getUser(bearer);
  if (authError || !user) return res.status(401).json({ error: "Sign in to E-Pandu again." });
  const mac = (label) => createHmac("sha256", pepper).update(`${label}|${user.id}|${part}`).digest("base64");

  if (body.action === "setup") {
    const { error } = await sb.from("pin_guards").upsert({ user_id: user.id, verifier: mac("verify"), attempts: 0, locked_until: null, updated_at: new Date().toISOString() });
    if (error) return res.status(500).json({ error: "Couldn't save your PIN. Try again." });
    return res.status(200).json({ s: mac("unlock") });
  }

  const { data: guard, error } = await sb.from("pin_guards").select("*").eq("user_id", user.id).maybeSingle();
  if (error) return res.status(500).json({ error: "Couldn't check your PIN. Try again." });
  if (!guard) return res.status(404).json({ error: "Encrypted chat isn't set up for this account yet." });
  if (guard.attempts >= LOCK_AFTER) return res.status(423).json({ error: "Too many wrong PINs. Choose “Forgot your PIN?” to start over with a new one." });
  if (Date.parse(guard.locked_until) > Date.now()) {
    const mins = Math.ceil((Date.parse(guard.locked_until) - Date.now()) / 60000);
    return res.status(429).json({ error: `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` });
  }
  const want = Buffer.from(guard.verifier, "base64"), got = Buffer.from(mac("verify"), "base64");
  if (want.length === got.length && timingSafeEqual(want, got)) {
    if (guard.attempts) await sb.from("pin_guards").update({ attempts: 0, locked_until: null, updated_at: new Date().toISOString() }).eq("user_id", user.id);
    return res.status(200).json({ s: mac("unlock") });
  }
  const attempts = guard.attempts + 1;
  const locked_until = attempts >= WAIT_AFTER && attempts < LOCK_AFTER ? new Date(Date.now() + WAIT_MINUTES * 60000).toISOString() : null;
  await sb.from("pin_guards").update({ attempts, locked_until, updated_at: new Date().toISOString() }).eq("user_id", user.id);
  const left = LOCK_AFTER - attempts;
  const error_ = attempts >= LOCK_AFTER ? "Too many wrong PINs. Choose “Forgot your PIN?” to start over with a new one."
    : locked_until ? `That PIN is wrong. Wait ${WAIT_MINUTES} minutes before trying again. ${left} tr${left === 1 ? "y" : "ies"} left after that.`
    : `That PIN is wrong. ${left} tr${left === 1 ? "y" : "ies"} left.`;
  return res.status(403).json({ error: error_ });
}
