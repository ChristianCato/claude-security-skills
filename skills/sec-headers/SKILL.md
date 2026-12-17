---
name: sec-headers
description: Set and check HTTP security headers and CORS for websites and apps built with Claude, on Vercel, Netlify, Next.js, Vite or Express. Covers Content-Security-Policy (built from what the page actually loads, rolled out report-only first), HSTS and preload, frame-ancestors against clickjacking, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, cookie attributes, and CORS that only allows the origins that need it. Use when asked about security headers, CSP or CORS, when a scanner flags missing headers, or as part of sec-review.
---

# Headers and CORS

Headers are cheap. They're a few lines in `vercel.json` or `netlify.toml`, and they shut whole classes of attack: clickjacking, MIME sniffing, downgrade to HTTP, and most of the damage an XSS bug can do. They're defence in depth, which is why missing ones are mostly minor findings. CORS is different: a wrong CORS rule can hand logged-in data to any website, so that one can be major.

Facts below were checked against MDN and OWASP documentation in December 2026 ([OWASP HTTP Headers Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html)).

## How to use this skill

1. **See what's sent now:** `node probe.mjs scan --url <local build or staging>`, or `curl -sI <url>`. Check the production build, because dev servers send different headers.
2. **Find where headers are set:** `vercel.json` (`headers`), `netlify.toml` or `_headers`, `next.config.js` (`headers()`), middleware, Express `helmet()`, or the host's dashboard.
3. **List everything the page loads:** scripts, styles, fonts, images, frames, and `fetch`/WebSocket destinations (Supabase, analytics, Stripe, the model API). That list becomes the CSP.
4. Add the headers, check nothing breaks, and report.

---

## 1. The baseline set

For Vercel, in `vercel.json`. Netlify's `_headers` file and Next.js `headers()` take the same values.

```json
{
  "headers": [{
    "source": "/(.*)",
    "headers": [
      { "key": "Strict-Transport-Security", "value": "max-age=63072000; includeSubDomains; preload" },
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
      { "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=(), payment=()" },
      { "key": "X-Frame-Options", "value": "DENY" },
      { "key": "Content-Security-Policy", "value": "<built in section 2>" }
    ]
  }]
}
```

- **[Strict-Transport-Security](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security)** tells browsers to use HTTPS only. Add `preload` and submit to [hstspreload.org](https://hstspreload.org/) only when every subdomain serves HTTPS, because preloading is hard to undo. Missing on an HTTPS site: **minor**.
- **[X-Content-Type-Options: nosniff](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Content-Type-Options)** stops browsers guessing file types, which matters for user uploads.
- **[Referrer-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy)** `strict-origin-when-cross-origin` (or `no-referrer` on pages with tokens in the URL, such as password reset).
- **[Permissions-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy)** switches off browser features the app doesn't use. Leave on only what it needs, for example `camera=(self)` for a scanner.
- **Clickjacking:** CSP `frame-ancestors 'none'` ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors)), plus `X-Frame-Options: DENY` for older browsers. Use `'self'` or specific origins if the app is meant to be embedded. Missing on a page with logged-in actions: **minor**.
- **Remove `X-Powered-By`** (`poweredByHeader: false` in Next.js, `app.disable('x-powered-by')` in Express). **Polish.**

## 2. Content-Security-Policy

A CSP tells the browser which sources it may load and run. Done well, an injected `<script>` simply doesn't run ([MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy), [OWASP CSP Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)).

**Start from this and add only what the page needs:**

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self';
connect-src 'self' https://<project>.supabase.co wss://<project>.supabase.co;
frame-src 'none';
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
object-src 'none';
upgrade-insecure-requests
```

- **Common additions:** Stripe (`script-src https://js.stripe.com; frame-src https://js.stripe.com https://hooks.stripe.com`), Google Fonts (`style-src https://fonts.googleapis.com; font-src https://fonts.gstatic.com`), analytics (`script-src` and `connect-src` for its domains), and Supabase Storage images (`img-src https://<project>.supabase.co`).
- **Avoid `'unsafe-eval'`, and `'unsafe-inline'` in `script-src`.** They undo most of the protection. Next.js and frameworks with inline scripts need nonces: generate a nonce per request in middleware and pass it to `<Script nonce>`. Next.js documents this pattern. `'unsafe-inline'` in `style-src` is a common, acceptable compromise.
- **No wildcards** such as `https:` or `*` in `script-src`.
- **Apps that compile in the browser** (`@babel/standalone` with `<script type="text/babel">`, or code that calls `new Function`) can't run without `'unsafe-eval'`, and usually `'unsafe-inline'` too. The real fix is to compile at build time (Vite, esbuild), which lets the CSP drop both. Until then, write the CSP anyway: list exact hosts rather than wildcards, pin `connect-src` to the app's own API and Supabase project, set `frame-ancestors`, `base-uri` and `object-src`, and put SRI on every CDN script (`sec-dependencies`). Record the `'unsafe-eval'` as a known gap with its reason rather than leaving the header off.
- **Roll out safely:**
  1. Ship it as `Content-Security-Policy-Report-Only` first.
  2. Use the site, every flow, and read the console for violations.
  3. Adjust, then switch to the enforcing header.
  4. Retest checkout, login (OAuth pop-ups), file uploads and embeds.
- **Static HTML sites** can use a `<meta http-equiv="Content-Security-Policy">` tag. It doesn't support `frame-ancestors` or reporting, so prefer the header where the host allows it.
- No CSP at all: **minor**. A CSP with `'unsafe-inline'` scripts or wildcards counts the same as none.

## 3. CORS

CORS decides which other websites' JavaScript may read your API's responses ([MDN CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)).

- **If only your own site calls your API, you need no CORS headers at all.** Same-origin requests don't use them. Many AI-written APIs add `Access-Control-Allow-Origin: *` "to fix an error" that was something else.
- **Reflecting the request's `Origin` together with `Access-Control-Allow-Credentials: true`** lets any website make requests as the logged-in user and read the answers. **Major.**
- **`*` is fine only for genuinely public, unauthenticated data.** Browsers refuse `*` with credentials anyway, but `*` on an API authorised by a bearer token in JavaScript still lets other sites call it with a stolen token.
- **Allow-list exact origins:** compare against a fixed list. Don't use `origin.endsWith('myapp.com')`, which `evilmyapp.com` passes, and don't use regexes without anchors.
- **Preview deployments** that need CORS: allow your own preview URL pattern, not all of `*.vercel.app`.
- **Supabase** sets its own CORS for its APIs. For Edge Functions, set CORS headers in the function and keep them as tight as above.

## 4. Cookies

Any cookie the app sets itself should be `Secure`, `HttpOnly` unless JavaScript must read it, and `SameSite=Lax` (or `Strict`), with a narrow `Path`. Use the `__Host-` prefix for session cookies where possible. Auth-library cookies are covered in `sec-auth`.

## 5. Caching of private pages

Responses with personal data should send `Cache-Control: private, no-store` so shared caches and CDNs don't keep them. Check Vercel and Netlify edge caching rules and `revalidate` settings, which must never be set on pages that vary by user. A CDN serving one user's page to another is a **blocker**.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| HSTS on HTTPS responses | Minor | A02 |
| `X-Content-Type-Options: nosniff` | Minor | A02 |
| Clickjacking protection (`frame-ancestors` / `X-Frame-Options`) | Minor | A02 |
| `Referrer-Policy` set | Polish | A02 |
| `Permissions-Policy` set | Polish | A02 |
| CSP enforced, no `unsafe-inline`/`unsafe-eval` scripts, no wildcards | Minor | A02 |
| No server version headers | Polish | A02 |
| CORS doesn't reflect any origin with credentials | Major | A01 |
| CORS allow-list uses exact origins | Major | A01 |
| No CORS headers where none are needed | Minor | A02 |
| App-set cookies `Secure`, `HttpOnly`, `SameSite` | Minor | A07 |
| Private responses not cached by shared caches | Blocker | A01 |

---

## Review output format

```
## Headers review: <project>

### Before → after (sec-probe scan, production build)
| Header | Before | After |
| --- | --- | --- |
| Content-Security-Policy | missing | enforced |
| Strict-Transport-Security | missing | max-age=63072000; includeSubDomains |

### Found
- [Major] api/_cors.ts:5 reflects Origin with credentials
- [Minor] No CSP

### Fixed
- vercel.json: six headers; CSP allows self, Supabase, Stripe and Plausible only
- api/_cors.ts: exact allow-list of 2 origins

### Checked after the change
- Login, Stripe checkout, avatar upload and the dashboard charts work with the CSP enforced; console clean
```
