// Public settings shared by the teacher app and the student website.
// The publishable key is meant to be public: what each person can see is decided by the database rules (supabase/schema.sql).
export const LIVE_SUPABASE_URL = "https://nnncvycvyrjpxeszspvg.supabase.co";
const liveSupabaseKey = "sb_publishable_tuSftoYI2VpyNawC5vMaFQ_PJRH4qzL";
const liveStudentSite = "https://guro-virid.vercel.app/";
const env = import.meta.env;
const sandbox = env?.VITE_PANDU_SANDBOX === "1";
if (sandbox && (!env.VITE_PANDU_SUPABASE_URL || !env.VITE_PANDU_SUPABASE_KEY || !env.VITE_PANDU_SITE ||
    new URL(env.VITE_PANDU_SUPABASE_URL).origin === new URL(LIVE_SUPABASE_URL).origin ||
    new URL(env.VITE_PANDU_SITE).origin === new URL(liveStudentSite).origin)) {
  throw new Error("Pandu Sandbox requires its own Supabase project and web deployment.");
}
export const SUPABASE_URL = sandbox ? env.VITE_PANDU_SUPABASE_URL : LIVE_SUPABASE_URL;
export const SUPABASE_KEY = sandbox ? env.VITE_PANDU_SUPABASE_KEY : liveSupabaseKey;
export const STUDENT_SITE = sandbox ? env.VITE_PANDU_SITE : liveStudentSite;
export const PRICE_MONTHLY = 299;
export const TRIAL_DAYS = 30;
export const FEEDBACK_EMAIL = "areedzgonzales@gmail.com";
export const MAX_FILE_MB = 10;
// Public key for phone notifications (the private half is only in Vercel, as VAPID_PRIVATE_KEY).
export const VAPID_PUBLIC = "BFyqSllaAnEyDcpP9Jlbl7qOE9ZXPOahsWRsT9RpJf1Gc95apDz_NRc6WizeAt3_EWlWEujcm2McUEB889lwGJQ";
