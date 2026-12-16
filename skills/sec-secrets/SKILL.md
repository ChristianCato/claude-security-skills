---
name: sec-secrets
description: Find and fix leaked secrets in websites and apps built with Claude. Checks for API keys and service keys in client code and the built bundle (VITE_, NEXT_PUBLIC_, PUBLIC_, REACT_APP_ prefixes), .env files committed to git, secrets anywhere in git history, keys hard-coded in source, logs or docs, and how secrets are stored on Vercel, Netlify and Supabase. Moves keys server-side, sets up scanning and says exactly what to rotate first. Use when asked to check for leaked keys or secrets, before making a repo public, before launch, or as part of sec-review.
---

# Secrets

The most common way vibe-coded apps get emptied is the simplest: a secret key sits in the JavaScript every visitor downloads, or in a commit that was "deleted" but is still in history. Bots scan public GitHub and live sites for keys constantly. Assume a leaked key has already been found.

Facts below were checked against vendor and OWASP documentation in December 2026. Follow the source link before you build on a detail.

## How to use this skill

1. **Search the working tree.** Run a scanner if one is available, otherwise grep:
   ```bash
   npx gitleaks detect --no-git -v            # working tree only
   npx gitleaks detect -v                      # full git history
   # or: docker run --rm -v "$PWD:/repo" trufflesecurity/trufflehog git file:///repo --only-verified
   ```
   [gitleaks](https://github.com/gitleaks/gitleaks), [TruffleHog](https://github.com/trufflesecurity/trufflehog). Without either, grep for the patterns in section 6.
2. **Search the built bundle.** Build the app (`npm run build`) and grep `dist/`, `.next/static/` or `build/` for the same patterns. This is what visitors actually get. Then run `sec-probe scan` against the running build.
3. **Trace every env var.** For each variable in `.env.example`, `.env*`, `vercel.json` and the code, write down where it's read (browser or server) and what it unlocks. A secret read anywhere a browser can reach is a blocker.
4. Fix, then list rotations for the owner (section 5), and report in the format at the end.

---

## 1. What counts as a secret

- **Secret:** anything that lets the holder act as the app or bypass its rules. Examples: the Supabase `service_role` or `sb_secret_` key, Stripe secret (`sk_`) and restricted (`rk_`) keys, Stripe webhook secrets (`whsec_`), OpenAI and Anthropic API keys, email and SMS provider keys, database connection strings with passwords, JWT signing secrets, OAuth client secrets, and cloud access keys.
- **Public by design:** keys built to sit in the browser. They're safe only because something else enforces the rules. Examples: the Supabase anon or publishable key (safe only if RLS is right, see `sec-database`), Stripe publishable keys (`pk_`), Firebase web config (safe only if Security Rules are right), and Google Maps browser keys (safe only if restricted by HTTP referrer in Google Cloud).
- Don't flag public keys as leaks. Do check that whatever protects them is actually switched on.

## 2. Client code and the bundle

- **Build tools inline some variables into the JavaScript bundle.** Anything with these prefixes ends up public: `VITE_` ([Vite env docs](https://vite.dev/guide/env-and-mode)), `NEXT_PUBLIC_` ([Next.js env docs](https://nextjs.org/docs/app/guides/environment-variables)), `PUBLIC_` (Astro, SvelteKit) and `REACT_APP_` (Create React App). A secret with one of these prefixes is a **blocker**, whatever the variable is called.
- **Hard-coded keys** in source files, config files, `index.html`, notebooks, test fixtures or docs are a **blocker** if they're live keys and the repo or site is public. If the repo is private, they're **major**.
- **Calling a paid API straight from the browser** (`fetch('https://api.openai.com/...')` with a key) means the key is in the bundle. Move the call into a server route or edge function that holds the key. See `sec-ai` for the AI-specific parts.
- **Server-only code paths in frameworks.** In Next.js, mark modules that read secrets with `import 'server-only'` so a client import fails the build ([Next.js docs](https://nextjs.org/docs/app/getting-started/server-and-client-components)). In Vite single-page apps there's no server: anything in `src/` is public.
- **Source maps** published to production expose the original source, comments included. That's a minor finding on its own, and the same as a bundle leak if a secret is in them. See `sec-deploy`.

## 3. Git and history

- **`.env` files committed,** even once, are a leak. Check `git log --all --full-history -- '*.env*' '.env*'`. `.env.example` with placeholder values is fine.
- **`.gitignore`** must cover `.env`, `.env.*` (but not `.env.example`), `*.pem`, `*.key`, service account JSON files, `.vercel`, and `supabase/.temp`.
- **Deleting a file doesn't remove it from history.** A key that was ever committed to a repo that's public, or will be, is leaked. **Rotate it first.** Rewriting history comes second and only cuts future exposure ([GitHub: removing sensitive data](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)). If the owner wants history cleaned, use [git filter-repo](https://github.com/newren/git-filter-repo). That rewrites every commit and needs a force-push, so it's the owner's call. Never do it unasked.
- **Turn on GitHub secret scanning and push protection** for the repo, so the next leak is blocked at `git push` ([secret scanning](https://docs.github.com/en/code-security/concepts/secret-security/secret-scanning), [push protection](https://docs.github.com/en/code-security/concepts/secret-security/push-protection)). Push protection is on by default for user-owned public repos; check private and organisation repos by hand.
- **Optional pre-commit hook:** `gitleaks protect --staged` in a pre-commit hook catches keys before they're committed at all.

## 4. Where secrets live in production

- **Vercel and Netlify environment variables,** scoped to the environments that need them. A production Stripe live key shouldn't also be in Preview. Store secrets as the "Secret" type on Vercel (formerly "Sensitive"), which makes them write-only after saving and redacts them from build logs ([Vercel: Config and Secret environment variables](https://vercel.com/docs/environment-variables/sensitive-environment-variables)). See `sec-deploy` for preview deployments.
- **Supabase Edge Functions** read secrets from `supabase secrets set`, never from the function source.
- **Never log secrets.** Check `console.log(process.env)`, error handlers that dump config, and request logging that includes `Authorization` headers. See `sec-privacy` for personal data in logs.
- **Never send secrets to the browser in API responses,** including inside error messages and debug fields.
- **Least privilege.** Use Stripe restricted keys with only the permissions the server needs, and scoped GitHub tokens. Use the Supabase anon or publishable key in any server code that doesn't need to bypass RLS.

([OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html))

## 5. Rotation: what to tell the owner

You can't rotate keys from the repo. Give the owner a numbered list, most dangerous first. For each key, say:

1. **Which key** it is and where it leaked: the bundle, a public repo, git history or a log.
2. **What it unlocks:** for example, "full read and write on every table, ignoring RLS", or "can charge and refund through your Stripe account".
3. **Where to rotate it:** the exact dashboard path, such as Supabase → Project Settings → API Keys, or Stripe → Developers → API keys → Roll key.
4. **What to update afterwards:** the env vars on Vercel or Netlify for each environment, then a redeploy.
5. **What to check:** usage logs for the period the key was exposed (Stripe, OpenAI and Anthropic usage, Supabase logs). If anything looks wrong, treat it as a breach and see `sec-resilience`.

Supabase's newer API keys (`sb_publishable_…` and `sb_secret_…`) can be rotated without downtime, unlike the legacy JWT `anon` and `service_role` keys ([Supabase API keys](https://supabase.com/docs/guides/api/api-keys)). Suggest moving to them when a legacy key has leaked.

## 6. Patterns to search for

```
sb_secret_                       Supabase secret key
"role":"service_role"            Supabase legacy service key (decode JWTs starting eyJ)
sk_live_ sk_test_ rk_live_        Stripe secret and restricted keys
whsec_                           Stripe webhook signing secret
sk-ant-                          Anthropic
sk-proj- sk-svcacct- sk-         OpenAI
AKIA ASIA                        AWS access key IDs
ghp_ github_pat_                 GitHub tokens
xoxb- xoxp-                      Slack tokens
SG.                              SendGrid
re_                              Resend
-----BEGIN .*PRIVATE KEY-----    private keys
postgres://…:…@  mongodb+srv://  connection strings with passwords
```

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| No secret keys in the built client bundle | Blocker | A04 |
| No secrets with `VITE_`/`NEXT_PUBLIC_`/`PUBLIC_`/`REACT_APP_` prefixes | Blocker | A04 |
| No live secrets hard-coded in source (public repo) | Blocker | A04 |
| No `.env` file ever committed | Blocker if public, major if private | A04 |
| No secrets anywhere in git history | Blocker if public, major if private | A04 |
| `.gitignore` covers env files and key files | Minor | A02 |
| Leaked keys rotated (owner confirms) | Blocker until done | A04 |
| Secret scanning and push protection on | Minor | A03 |
| Production secrets not shared with Preview | Major | A02 |
| Secrets stored as write-only "Secret" values on the host | Minor | A02 |
| No secrets in logs or API responses | Major | A09 |
| Third-party keys use least privilege | Minor | A01 |
| Public browser keys restricted where the provider allows it (Maps referrers, Firebase App Check) | Minor | A02 |

---

## Review output format

```
## Secrets review: <project>

### Found
- [Blocker] Supabase service_role key in VITE_SUPABASE_SERVICE_KEY, read in src/lib/admin.ts:3 and shipped in dist/assets/index-*.js
- [Major] .env committed in 3a1c9e2 (removed in 8d02f11, still in history); contains STRIPE_SECRET_KEY

### Fixed
- Admin queries moved to api/admin.ts using process.env.SUPABASE_SERVICE_ROLE_KEY (server only); browser now calls the API
- .gitignore: added .env.*, !.env.example, *.pem

### Needs the owner (rotate in this order)
1. Supabase service_role key: full access to every table, bypasses RLS. Supabase → Project Settings → API Keys. Then update SUPABASE_SERVICE_ROLE_KEY on Vercel (Production only) and redeploy.
2. Stripe secret key from git history: can charge and refund. Stripe → Developers → API keys → Roll. Check Stripe logs since 3 November.

### Proved
- sec-probe scan on the production build: no secret keys in 6 scripts
```
