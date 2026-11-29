// Public settings shared by the teacher app and the student website.
// The publishable key is meant to be public: what each person can see is decided by the database rules (supabase/schema.sql).
export const SUPABASE_URL = "https://nnncvycvyrjpxeszspvg.supabase.co";
export const SUPABASE_KEY = "sb_publishable_tuSftoYI2VpyNawC5vMaFQ_PJRH4qzL";
export const STUDENT_SITE = "https://guro-virid.vercel.app/";
export const PRICE_MONTHLY = 499;
export const TRIAL_DAYS = 30;
export const FEEDBACK_EMAIL = "areedzgonzales@gmail.com";
export const MAX_FILE_MB = 10;
// Public key for phone notifications (the private half is only in Vercel, as VAPID_PRIVATE_KEY).
export const VAPID_PUBLIC = "BFyqSllaAnEyDcpP9Jlbl7qOE9ZXPOahsWRsT9RpJf1Gc95apDz_NRc6WizeAt3_EWlWEujcm2McUEB889lwGJQ";
