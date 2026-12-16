---
name: sec-abuse
description: Protect apps built with Claude from abuse and runaway costs. Covers rate limits on login, sign-up, password reset, OTP, contact forms and AI endpoints, bot sign-ups and form spam (Cloudflare Turnstile, hCaptcha, honeypots), email and SMS sending that can be turned against other people, request size and pagination limits, expensive queries, free-tier and trial abuse, and billing alerts on every paid service. Uses Vercel Firewall rules, Supabase Auth limits or a small store-backed limiter. Use when an app has public forms, sign-up, AI or messaging features, when asked about rate limiting, bots, spam or cost protection, or as part of sec-review.
---

# Abuse and limits

Not every attack is a breach. Some just cost money or reputation. Examples: a script that creates 40,000 accounts, a contact form used to send spam from your domain, a password reset endpoint used to flood someone's inbox, an AI chat endpoint that runs up a £3,000 bill overnight, or an SMS verification page that sends texts to premium-rate numbers. Vibe-coded apps rarely limit anything, because nothing in a demo needs limiting.

Facts below were checked against Vercel, Supabase and OWASP documentation in December 2026 ([OWASP Denial of Service Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Denial_of_Service_Cheat_Sheet.html)).

## How to use this skill

1. **List every endpoint that costs something or affects someone else when called:** login, sign-up, reset, OTP, magic link, contact and feedback forms, invites, anything that sends email or SMS, AI calls, file uploads, exports, search, and webhooks to third parties.
2. **For each one, write down** what limits it today (none, the auth provider, the host's firewall, code) and what a script calling it 10,000 times would cost or cause.
3. Add limits, then prove them with `sec-probe rate` on local or staging, and report.

---

## 1. Rate limits

| Endpoint | Sensible starting limit | Key by |
| --- | --- | --- |
| Login | 5–10 per minute | IP and email |
| Sign-up | 3–5 per hour | IP |
| Password reset, magic link, OTP | 3 per hour | email or phone, and IP |
| Checking a login code or OTP | 5 wrong guesses, then the code is dead | the code or account, not only IP (`sec-auth`) |
| Contact or feedback form | 5 per hour | IP |
| AI endpoints | per user per minute, plus a daily token budget | user id |
| Everything else in `/api` | 60–100 per minute | user id or IP |

- **Supabase Auth has built-in limits** on its own endpoints. Per IP, the token endpoint allows 150 requests per 5 minutes, and sign-up, recover, OTP and magic link allow 30 per 5 minutes. The built-in email sender allows only 2 emails an hour per project, so production needs custom SMTP. These are tuned in the dashboard ([Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)). Your own API routes aren't covered.
- **On Vercel, the Firewall can rate limit by path and IP** on every plan: Hobby gets one rule per project, Pro gets more. The default window is 100 requests per 60 seconds, returning 429 ([Vercel WAF rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)). It's a good outer layer for login and sign-up paths. For limits keyed by user, use Vercel's rate-limiting SDK or a store.
- **In code,** a limiter needs a shared store: Upstash Redis with `@upstash/ratelimit`, Vercel KV, or a Postgres table. **An in-memory counter doesn't work on serverless,** because each instance has its own memory. If you find one, that's the finding.
- **Return 429 with `Retry-After`,** and log it (`sec-resilience`).
- No limit on login or sign-up: **major**. No limit on an endpoint that sends email or SMS or calls a paid API: **major**.

## 2. Bots and spam

- **Add a challenge to sign-up and public forms:** [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) (free, no puzzles for most people), hCaptcha, or Vercel BotID. **Verify the token on the server.** A widget whose answer is never checked does nothing; that's **major** where it's the only control.
- **A honeypot field** (hidden from people, filled by bots) is a free extra layer.
- **Email confirmation before the account can do anything** that costs you or reaches other people.
- **Disposable email domains:** block them only if trials or free credits are being abused.

## 3. Features that reach other people

- **Contact forms send to you, never to an address the visitor types.** A form that emails "a copy to yourself" to any address turns your domain into a spam relay. **Major.**
- **Invites and share-by-email** are limited per user per day, and the email can't contain arbitrary visitor text with links.
- **SMS:** restrict to the countries you serve, rate limit per number and per IP, and set a spend cap with the provider. SMS pumping fraud targets exactly these pages.
- **Messages and comments** visible to other users need a way to report and remove them.

## 4. Size and cost limits

- **Request body size:** set limits (Next.js `bodySizeLimit` for Server Actions, `express.json({ limit: '100kb' })`).
- **Pagination with a maximum page size** on every list endpoint. `?limit=1000000` shouldn't work.
- **Expensive queries:** searches use indexes, and exports run as background jobs with limits.
- **Uploads:** size and count limits (`sec-input`).
- **AI:** cap `max_tokens` and input length, and set a daily budget per user (`sec-ai`).
- **Timeouts** on outbound requests and serverless functions, so a slow third party doesn't hold everything open.

## 5. Billing alerts and caps (owner)

Mark these `manual` and give the owner the list:

- **Vercel:** Spend Management on Pro, with a cap and notifications.
- **Supabase:** spend cap on, or usage alerts if it's off.
- **Model providers:** monthly spend limits per project (`sec-ai`).
- **Email and SMS providers:** sending limits and alerts.
- **Cloud storage and egress:** alerts.

A paid service with no cap or alert at all is **major**, because that's the difference between an annoying morning and a four-figure bill.

## 6. Trials and free tiers

If the product gives credits or a free tier, check that limits are enforced on the server, keyed by the account, and that deleting and re-creating an account doesn't reset them where that matters.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| Login rate limited | Major | A07 |
| Sign-up rate limited and bot-protected | Major | A06 |
| Reset, OTP and magic link rate limited per address | Major | A07 |
| Email/SMS/AI endpoints rate limited per user or IP | Major | A06 |
| Rate limiter uses a shared store, not memory | Major | A06 |
| Captcha tokens verified on the server | Major | A06 |
| Contact form can't send to visitor-chosen addresses | Major | A06 |
| Custom SMTP set for auth emails (owner confirms) | Minor | A06 |
| Body size and page size limited | Minor | A06 |
| Outbound timeouts set | Minor | A10 |
| Spend caps or alerts on every paid service (owner confirms) | Major | A06 |
| Free credits enforced server-side | Major | A06 |
| Login and sign-up return 429 after the limit (probed) | Major | A07 |

---

## Review output format

```
## Abuse review: <project>

### Endpoints
| Endpoint | Costs or affects | Limit before → after | Probed |
| --- | --- | --- | --- |
| POST /api/contact | sends email | none → 5/hour/IP + Turnstile | 429 on 6th |
| POST /api/chat | OpenAI | none → 20/min/user, 50k tokens/day | 429 on 21st |

### Found
- [Major] lib/rateLimit.ts:3 counts in a Map; resets on every cold start

### Fixed
- @upstash/ratelimit on contact and chat; Turnstile verified in api/contact.ts:18

### Needs the owner
- Turn on Vercel spend management and the OpenAI project limit; add a Vercel Firewall rule for /auth/*
```
