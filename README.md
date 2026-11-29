# Madridistas World — Version 3 (Supabase Auth)

## Included
- Existing four-language responsive fan-site prototype and Squad & Player Center
- Supabase JavaScript client integration
- Email/password registration
- Email/password sign-in and sign-out
- Password-reset email request
- Persistent Supabase session
- Display name sent as Auth user metadata; the SQL trigger creates the matching `profiles` row
- Public project URL and Publishable key in `supabase-config.js`

## Setup / test
1. Keep `index.html`, `auth.js`, and `supabase-config.js` in the same folder.
2. Upload the whole `madridistas_world` folder to a static HTTPS host (for example Vercel) or serve it locally over HTTP. Opening `index.html` directly as `file://` is not a reliable way to test email redirects.
3. In Supabase, open Authentication → URL Configuration.
4. Set **Site URL** to your deployed HTTPS site URL.
5. Add the deployed URL (and any local development URL you actually use) to **Redirect URLs**.
6. Ensure Authentication → Sign In / Providers → Email is enabled.
7. Test registration with an email address you control, then confirm the email if confirmation is enabled.
8. Test sign-in and sign-out.

## Security notes
- The Publishable key is expected to be visible in browser code.
- Never add an `sb_secret_` key, database password, or service-role key to this project, GitHub, or a browser.
- The existing SQL schema enables RLS for `profiles` and `players`.
- This version does not yet implement database-backed player management, real votes, or a secure admin panel. Those are separate next steps.
- Do not grant admin access by changing a client-side value. Admin role must be assigned through a trusted server-side process and enforced by RLS.

## Troubleshooting
- If registration succeeds but no session appears, check the email inbox and spam folder for the confirmation message.
- If email confirmation links fail, configure Site URL and Redirect URLs after deployment and configure a real SMTP provider if Supabase's default email service limits delivery.
- If browser console says Supabase is undefined, confirm the CDN script is reachable and the internet connection is active.
