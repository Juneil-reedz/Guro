import { createClient } from "@supabase/supabase-js";
import { LIVE_SUPABASE_URL, PRICE_MONTHLY } from "../src/shared/config.js";

const dateLabel = new Intl.DateTimeFormat("en-PH", { dateStyle: "long", timeZone: "Asia/Manila" });

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).end();
  const { CRON_SECRET, RESEND_API_KEY, BILLING_EMAIL_FROM, SUPABASE_SERVICE_ROLE_KEY, POLAR_ENV } = process.env;
  if (!CRON_SECRET || req.headers.authorization !== `Bearer ${CRON_SECRET}`) return res.status(401).end();
  if (!RESEND_API_KEY || !BILLING_EMAIL_FROM || !SUPABASE_SERVICE_ROLE_KEY || POLAR_ENV === "sandbox") return res.status(503).end();

  const db = createClient(LIVE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const now = new Date();
  const deadline = new Date(now.getTime() + 7 * 86400_000);
  const { data, error } = await db.from("teachers").select("id,email,trial_started_at,trial_ends")
    // Only Polar trials have a saved card to charge. Trials from Pandu 1.0.7 and earlier end without a charge.
    .eq("plan", "trial").not("trial_started_at", "is", null).not("polar_customer_id", "is", null)
    .eq("polar_trial_cancels", false).eq("complimentary", false)
    .is("trial_reminder_sent_at", null).gt("trial_ends", now.toISOString()).lte("trial_ends", deadline.toISOString())
    .or(`polar_paid_until.is.null,polar_paid_until.lte.${now.toISOString()}`)
    .or(`paid_until.is.null,paid_until.lte.${now.toISOString()}`)
    .neq("email", "").order("trial_ends").limit(100);
  if (error) return res.status(500).end();

  let failed = 0;
  for (let offset = 0; offset < data.length; offset += 8) {
    const outcomes = await Promise.allSettled(data.slice(offset, offset + 8).map(async (teacher) => {
      const date = dateLabel.format(new Date(teacher.trial_ends));
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json",
          "Idempotency-Key": `epandu-trial-reminder-${teacher.id}-${teacher.trial_started_at}` },
        body: JSON.stringify({ from: BILLING_EMAIL_FROM, to: [teacher.email], subject: "Your E-Pandu trial ends soon",
          text: `Your E-Pandu trial ends on ${date} (Philippine time). Polar will automatically charge ₱${PRICE_MONTHLY} to the card saved at checkout, then charge monthly.\n\nTo update your card or cancel before the charge, open E-Pandu → Account → Manage Polar subscription. If you cancel or payment cannot be completed, Basic and your local records stay available. Student access to your shared classes pauses and returns after successful payment.` }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error("Email request failed");
      const result = await db.from("teachers").update({ trial_reminder_sent_at: new Date().toISOString() })
        .eq("id", teacher.id).eq("trial_started_at", teacher.trial_started_at).is("trial_reminder_sent_at", null);
      if (result.error) throw result.error;
    }));
    failed += outcomes.filter((outcome) => outcome.status === "rejected").length;
  }
  return res.status(failed ? 502 : 200).json({ sent: data.length - failed, failed });
}
