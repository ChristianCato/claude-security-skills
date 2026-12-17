---
name: sec-auth
description: Check and fix authentication and sessions in apps built with Claude. Covers how the server decides who the user is (Supabase getClaims rather than getSession, verified JWTs, never trusting a user id sent by the browser), sign-up and email confirmation, password rules and leaked-password checks, password reset and magic links, OAuth redirect URLs, session cookies and expiry, sign-out, MFA for admin accounts, and login error messages. Use when an app has logins, when asked about auth or session security, or as part of sec-review.
---

# Authentication

Authentication answers "who is this?". Vibe-coded apps usually get the login screen right, because a library draws it. Where they go wrong is behind it: the server takes the browser's word for who the user is, or trusts a session it never checked. Whether that user may touch a given record is a separate question, which `sec-access` covers.

Facts below were checked against Supabase, Next.js and OWASP documentation in December 2026. Follow the source link before you build on a detail.

## How to use this skill

1. **Find every place identity is decided.** Search for `getSession`, `getUser`, `getClaims`, `auth()`, `getServerSession`, `currentUser`, `jwt.verify`, `jwt.decode`, `Authorization`, `cookies()`, and any `userId`/`user_id` read from a request body, query string or header.
2. **Find the auth settings.** Read `supabase/config.toml` (`[auth]`), the auth provider's config files and any custom login code. Some settings are only in the dashboard, so mark those `manual`.
3. Go through the sections below, then fix, prove and report.

---

## 1. The server decides who the user is

- **Never trust a user id from the browser.** `const { userId } = await req.json()` followed by a query for that user's data is a **blocker**: anyone can send someone else's id. Take the id from a verified token or session on the server.
- **Supabase on the server:** use `supabase.auth.getClaims()` to protect pages and data. It verifies the JWT signature. Use `getUser()` when you need the freshest user record from the Auth server. **Never trust `getSession()` in server code**, because it reads the cookie without checking it ([Supabase server-side auth](https://supabase.com/docs/guides/auth/server-side/nextjs)). Trusting `getSession()` for an authorisation decision is a **major** finding.
- **Decoding isn't verifying.** `jwt.decode()` or `atob(token.split('.')[1])` reads a token anyone can forge. Use `jwt.verify()` with the right secret or JWKS, and pin the algorithm (`algorithms: ['RS256']` or `['HS256']`). Reject `alg: none`. Decoding without verifying is a **blocker**.
- **Next.js:** middleware (now called Proxy) is not an authorisation boundary. As of December 2026, Next.js no longer treats Proxy bypasses as vulnerabilities ([Next.js December 2026 security release](https://nextjs.org/blog/december-2026-security-release)). Check auth again in each Route Handler, Server Action and data-access function. A redirect in middleware alone is a **major** finding, and a **blocker** if the route returns private data. Server Actions are public endpoints too: check the user inside every one.
- **Protect API routes, not only pages.** A page that redirects logged-out users is cosmetic if `/api/…` behind it answers anyone.
- **A sign-in screen in the browser isn't a lock.** In a single-page app, the check that shows the sign-in screen runs in the visitor's browser, so anyone can skip it by putting a made-up session in `localStorage` or by opening the files directly. Checking the token's expiry and email in the browser makes the screen behave better, but it's still only a screen. What protects the data is what the server and the database refuse: RLS, API routes that verify the token, and the host's own access controls.
- **Data shipped as static files is public.** Anything in the deployed folder, such as `data/*.json`, a `.csv`, or a `data.js` the page loads, can be fetched by anyone who knows or guesses the URL, signed in or not. For an internal tool, either move that data behind an authenticated API route or an RLS-protected table, or put the whole site behind the host's access control. On Vercel, Deployment Protection set to "All Deployments" covers production domains as well as previews, on every plan ([Vercel Deployment Protection](https://vercel.com/docs/deployment-protection), checked 17 December 2026). Business or personal data in a public static file is a **blocker**. Prove it with `sec-probe send --path /data/<file>.json` and no token.

## 2. Sign-up and accounts

- **Email confirmation** on for apps where an email address matters. Otherwise anyone can sign up as someone else's address.
- **Open sign-up only if the product needs it.** Internal tools and dashboards for a known team should disable public sign-up (Supabase: Auth settings, or `enable_signup = false` in `config.toml`) and invite users instead. Open sign-up on an internal tool that holds company data is **major**.
- **Anonymous sign-ins**, if enabled, create real `authenticated` users. RLS policies that check only `to authenticated` then let anonymous users in. Check `is_anonymous` in the JWT where it matters.
- **Account enumeration.** Sign-up, login and reset should give the same response whether or not the email exists ([OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)). "No account with that email" is **minor**.
- **Bots** filling sign-up forms belong to `sec-abuse`.

## 3. Passwords

- **Minimum length 8, with no forced complexity rules or forced periodic changes.** Allow long passphrases and paste. Check new passwords against known breached passwords; Supabase calls this leaked password protection, and it's a dashboard setting.
- **Never store or log passwords yourself.** If the app has its own password table, it must use Argon2id, scrypt or bcrypt ([OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)). Plain text, MD5 or SHA-anything is a **blocker**. Prefer the auth provider over hand-rolled password storage.

## 4. Password reset and magic links

- **Reset tokens are single-use, expire quickly and are random.** Auth providers handle this. Hand-rolled reset flows need checking against the [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).
- **Redirect URLs are allow-listed.** Supabase's Site URL and Redirect URLs, and OAuth callback URLs, should list exact production and staging URLs. Wildcards such as `https://*.vercel.app/**` let any Vercel project receive your users' login tokens: **major**. Use your own team's preview URL pattern at most.
- **Reset links in email** shouldn't land on a page that loads third-party scripts, because the token in the URL leaks through the `Referer` header. Use `Referrer-Policy` (see `sec-headers`).
- **Changing email or password** requires the current password or a recent login.

### Login codes and OTPs

A six-digit code has a million possible values. With no limit on wrong guesses, a script gets through them in hours, and much faster if the code never changes while it guesses. The [OWASP Multifactor Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) asks for strict attempt limits, a short life and single use.

- **Count wrong guesses per account or per code, not only per IP.** After about five wrong guesses, the code is dead and the user asks for a new one. Per-IP limits alone don't stop a guesser spread across many addresses.
- **Codes expire** in minutes, are used once, and a new code replaces the old one.
- **Supabase:** its verify endpoint allows 30 requests per 5 minutes per IP, and email codes and magic links last one hour by default ("Email OTP expiration" in the dashboard). Supabase doesn't document a per-code limit, so shorten the expiry to 10 to 15 minutes, and treat the per-IP limit as one layer ([Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), checked 16 December 2026). Mark it `manual` for the owner to confirm.
- **Hand-rolled codes** (a code stored in your own table and checked in an API route) need the attempt counter, expiry and single use written in, and compared with a constant-time check. Code with no attempt limit is **major**, and a **blocker** when the code is the only thing between a stranger and an account.
- Prove it with `sec-probe rate` on the local verify route using a wrong code: expect a 429 or a "request a new code" response well before 25 tries.

## 5. Sessions and cookies

- **Cookies holding sessions:** `HttpOnly` where the client doesn't need to read them, `Secure`, `SameSite=Lax` or `Strict`, and a narrow `Path`. Supabase's SSR helpers manage their own cookies. Don't copy tokens into extra cookies or `localStorage` by hand.
- **Tokens in `localStorage`** can be read by any script on the page, so an XSS bug becomes account takeover. That's the default for browser-only Supabase apps and acceptable if XSS is handled (`sec-input`) and a CSP is set (`sec-headers`). Note it as **minor** without a CSP.
- **Expiry:** short-lived access tokens (Supabase defaults to one hour) with refresh tokens. Admin sessions should time out sooner.
- **Sign-out** revokes the session on the server (`signOut({ scope: 'global' })` when the user asks to sign out everywhere), not only in the browser.
- **After a password change, other sessions end.**
- See the [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## 6. OAuth and social login

- **Use the provider SDK's flow with PKCE.** Don't parse tokens out of URL fragments by hand.
- **Request the smallest scopes** that the feature needs. Read-only Google Drive, not full Drive.
- **Link accounts by verified email only,** or an attacker can sign up with a provider that doesn't verify email and take over an existing account.

## 7. Admin accounts and MFA

- **Admin is a server-checked role** (see `sec-access` and `sec-database`), never a flag in `user_metadata` or `localStorage`.
- **MFA for admin and staff accounts** that can see other people's data, and for the dashboards that run the app: Supabase, Vercel, GitHub, Stripe, the domain registrar ([OWASP MFA Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)). An app can be perfect and still lost through the owner's Vercel password. Mark the owner's own accounts `manual`.

## 8. Errors

- **Login errors are generic:** "Email or password is wrong."
- **Auth failures are logged** with the user id or email, IP and time, but never the password (see `sec-resilience`).
- **Rate limits on login, sign-up, reset and OTP** belong to `sec-abuse`.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| Server never takes the user id from the request body or query | Blocker | A01 |
| Tokens verified, not decoded | Blocker | A07 |
| Supabase server code uses `getClaims`/`getUser`, not `getSession` | Major | A07 |
| Every API route, Route Handler and Server Action checks the user | Blocker | A07 |
| No business or personal data in static files served to anyone (probed) | Blocker | A01 |
| Auth not enforced only in middleware/Proxy | Major | A01 |
| Public sign-up disabled where the product doesn't need it | Major | A07 |
| Email confirmation on where email matters (owner confirms) | Minor | A07 |
| Anonymous users can't reach member-only data | Major | A01 |
| Passwords stored by the provider or with Argon2id/scrypt/bcrypt | Blocker | A04 |
| Leaked password protection on (owner confirms) | Minor | A07 |
| Redirect URLs allow-listed without broad wildcards | Major | A07 |
| Login codes and OTPs limited per account or code, short-lived and single-use | Major | A07 |
| Session cookies `Secure`, `HttpOnly` where possible, `SameSite` | Minor | A07 |
| Sign-out revokes server-side | Minor | A07 |
| No account enumeration in login, sign-up or reset | Minor | A07 |
| MFA on admin accounts and the owner's hosting accounts (owner confirms) | Major | A07 |

---

## Review output format

```
## Auth review: <project>

### Found
- [Blocker] api/report.ts:12 reads userId from the request body and queries that user's data
- [Major] middleware.ts:8 is the only auth check for /dashboard; app/api/data/route.ts has none
- [Major] Supabase redirect URLs include https://*.vercel.app/** (config.toml:31)

### Fixed
- api/report.ts: user id now from supabase.auth.getClaims(); body userId ignored
- app/api/data/route.ts: returns 401 without a verified user
- config.toml: redirect URLs narrowed to production and this team's preview pattern

### Needs the owner
- Turn on leaked password protection and MFA for your own Supabase, Vercel and GitHub accounts

### Proved
- idor: a request with no token to /api/data now returns 401 (was 200)
```
