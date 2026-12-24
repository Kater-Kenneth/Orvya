# Authentication guide

Orvya uses **Supabase Auth** through the official client (vendored at `js/vendor/supabase.js`, version in `js/vendor/SUPABASE-VERSION.txt`). Email + password, with email confirmation and password reset by email. The PKCE flow is used, which is the recommended flow for browser apps.

## 1. Connect the site to your Supabase project
1. Apply the 9 migrations (see `docs/DATABASE.md`) and create your first admin.
2. Open `js/config.js` and replace the two placeholders with your **Project URL** and **anon / publishable key** (Supabase: Project Settings > API). Both are public by design. **Never** put a `service_role` key there.
3. Until you do this, account pages show "Orvya is not connected to its database yet" and the forms are disabled. Nothing breaks.

## 2. Supabase dashboard settings (Authentication)
| Setting | Value | Why |
|---|---|---|
| URL Configuration > **Site URL** | `http://localhost:3000` while developing; your real address at launch (for example `https://connect.tidefitech.com`, once the domain is confirmed) | Base for links in emails |
| URL Configuration > **Redirect URLs** | `http://localhost:3000/auth-callback.html` and `http://localhost:3000/reset-password.html`; at launch add the same two paths on the real domain. Avoid wildcards in production. | Supabase refuses redirects not on this list (open-redirect protection) |
| Sign In / Providers > **Email** | enabled, **Confirm email = ON** | Stops fake or mistyped addresses |
| Sign In / Providers > Email | **Secure email change = ON** | Needed when email change is added |
| Password policy | minimum length **8** and require lower case, upper case and digits | Matches the checks on our forms |
| Password policy | "Prevent use of leaked passwords" if your plan offers it | Blocks known breached passwords |
| Attack Protection | **CAPTCHA** (hCaptcha or Cloudflare Turnstile) before launch | Stops bot sign-ups. Needs a small front-end change (captcha token); planned for Milestone 14. |
| Emails > **SMTP** | set up **custom SMTP** (for example Resend, Brevo, Mailgun) before launch | The built-in sender is for testing only and has a very low hourly limit, so real users would not receive emails |
| Emails > Templates | brand the Confirm signup and Reset password emails as Orvya; keep `{{ .ConfirmationURL }}` | Trust and clarity |
| Sessions | JWT expiry 3600 s (default); keep refresh-token rotation ON | Short-lived access tokens |

PKCE note: a confirmation or reset link must be opened in the **same browser** that requested it. If someone confirms on another device, their email is still confirmed; the callback page tells them to log in instead.

## 3. What is built
- **Register** (`register.html`): name, email, password (live requirements), confirm, agree to terms. Shows "Check your email" and a Resend button with a 60-second cooldown. If an email is already registered the screen looks identical (no account enumeration).
- **Log in** (`login.html`): generic error for wrong password or unknown email; friendly messages for unconfirmed email, rate limits and lost connection; supports `?next=` returns to the page the person wanted.
- **Email confirmation** (`auth-callback.html`): exchanges the one-time code for a session, then welcomes the person; clear message for expired or reused links.
- **Forgot / reset password**: same answer whether or not the account exists; reset form only opens from a valid one-time link; after changing the password the person must log in again.
- **Sessions**: restored on reload and new tabs; signing out in one tab signs out other tabs; a session revoked on the server is detected on the next protected page.
- **Protected pages** (`settings.html`, `notifications.html`): the page stays hidden until the **server** confirms the session (`getUser`), not just a value in browser storage.
- **Profile**: edit display name, username, headline, location, bio; upload a photo (type and size checked, resized to 512 px, converted to WebP, which also removes hidden location data); profile completion meter; public profile page shows only public fields.
- **Account**: change password, log out, sign out on every device (with confirmation).
- **Restricted accounts**: a suspended person sees a banner explaining why; the database already blocks their writes.
- **Header**: Log in / Sign up when signed out; bell and avatar menu when signed in.

## 4. Security design (what is enforced where)
- Real protection is in the **database** (Row Level Security, column grants, triggers; see `docs/DATABASE.md`). The browser code only drives the interface. Hiding a page or setting a flag in storage never grants anything.
- `?next=` accepts only plain page names on this site; absolute URLs, `//host`, `javascript:`, backslashes and encoded tricks all fall back to the home page (25 hostile samples are unit-tested).
- Passwords, tokens and emails are never logged or put in URLs. Storage holds only the Supabase session (`orvya-auth*`) and the theme.
- Every piece of user text is rendered as text (never HTML).
- Submit buttons lock while a request runs (double-click sends one request).

## 5. Not built yet (deliberately)
Change of email address, multi-factor authentication, social login, CAPTCHA, account deletion request, email notification preferences. Account deletion and CAPTCHA are scheduled before launch.

## 6. Manual test on your real project (do this once configured)
1. Register with a real address. Confirm the email arrives (check spam), the link signs you in and you see "Welcome to Orvya".
2. Log out, log in with a wrong password (generic message), then the right one.
3. Forgot password: link arrives, new password works, old one does not.
4. Reload and open a second tab: still signed in. Log out in one tab: the other follows.
5. In a private window open `settings.html`: you are sent to log in, then returned after logging in.
6. Edit your profile and upload a photo; open your public profile in a private window (no email visible).
7. In the SQL Editor run `select * from public.account_restrictions;` after suspending a test user with `admin_set_suspension`; log in as them and check the banner appears and posting is refused.
8. Run the database checks in `docs/DATABASE.md` section 4 with two real accounts.

## 7. What the automated tests prove, and do not
34 browser tests drive the **real Supabase client** in real Chromium against an **emulator** of Supabase's auth, database and storage endpoints (`tests/browser/emulator.mjs`). They prove our pages and client code behave correctly given those responses. They do **not** prove how a real Supabase server behaves (real email delivery, real rate limits, real PKCE verification); that is what section 6 is for.
