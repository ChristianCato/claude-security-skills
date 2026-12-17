---
name: sec-deploy
description: Check and fix deployment configuration for apps built with Claude on Vercel, Netlify and similar hosts. Covers environment variables scoped per environment, preview and branch deployments (protection, and whether they use production data and keys), exposed debug, test, seed and admin routes, source maps and stack traces in production, files served that shouldn't be (.env, .git, backups), HTTPS and domains, staging separated from production, cron and function endpoints, and who has access to the hosting accounts. Use when deploying or before launch, when asked about Vercel, Netlify, preview deployments or environment variables, or as part of sec-review.
---

# Deployment

The code can be fine and the deployment can still give it away. Common ways that happens:

- a preview URL that's public and running on the production database
- a `/api/seed` route that still works in production
- source maps that publish the original code
- a stack trace that names the database host

Hosts make shipping one click, which means they also make these mistakes one click.

Facts below were checked against Vercel and Netlify documentation in December 2026.

## How to use this skill

1. **Read the deployment config:** `vercel.json`, `netlify.toml`, `_redirects`, `_headers`, the framework config (source maps, `output`), `.env.example`, any cron config, and every file in `api/`, `app/api/`, `pages/api/`, `netlify/functions/` and `supabase/functions/`.
2. **Ask the owner, or check with their CLI or MCP and their permission,** which environments exist, which URLs are public, and which env vars are set where (`vercel env ls`, `netlify env:list`). Never print secret values. List names and scopes only.
3. Run `sec-probe scan` against the production build locally and, with the owner's say-so, against staging or a preview URL.
4. Fix what's in the repo, list the dashboard items for the owner, and report.

---

## 1. Environment variables per environment

- **Production, Preview and Development get different values** for anything that touches real data or money: database URL and keys, Stripe keys (test outside production), email provider, model API key. Preview deployments with production secrets: **major**. Vercel lets you scope each variable to environments, and has a team setting to keep production secret values separate ([Vercel environment variables](https://vercel.com/docs/environment-variables)).
- **Store secrets as the write-only "Secret" type on Vercel,** formerly called Sensitive ([Vercel: Config and Secret variables](https://vercel.com/docs/environment-variables/sensitive-environment-variables)). Netlify lets you mark variables as containing secret values ([Netlify environment variables](https://docs.netlify.com/build/environment-variables/overview/)).
- **Changing a variable needs a redeploy** before it takes effect. Note it whenever you tell the owner to rotate something.
- **Remove variables nothing uses.** Every unused secret is one more thing to leak. **Polish.**
- **Build-time variables** with public prefixes are baked into the bundle (`sec-secrets`, section 2).

## 2. Preview and branch deployments

- **Vercel protects previews by default** for new projects: Standard Protection with Vercel Authentication covers every URL except production domains ([Vercel Deployment Protection](https://vercel.com/docs/deployment-protection)). Check it hasn't been turned off. Previews made public "so the client can see them" are the usual reason it has.
- **Netlify Deploy Previews are public** unless password protection (a paid feature) or a team default is set ([Netlify password protection](https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/)).
- **A public preview on production data and keys is a blocker.** A public preview on test data is **minor**, with an extra `X-Robots-Tag: noindex` so search engines don't index it.
- **Previews run your unmerged code,** including code from pull requests. On a public repo, don't let fork PRs deploy with secrets.
- **Shareable links and bypass tokens** for previews should expire.

## 3. Routes that shouldn't be live

Search for these, and run `sec-probe scan`:

- **Debug and test routes:** `/api/debug`, `/api/test`, `/api/seed`, `/api/reset`, `/api/migrate`, `/api/admin/*` without a role check (`sec-access`), `/api/env`, `/api/health` that returns config. Remove them, or gate them on `process.env.NODE_ENV !== 'production'` **and** an admin check. A route that resets or seeds production data: **blocker**. One that returns env or config: **blocker**.
- **Cron endpoints** (`vercel.json` `crons`) are ordinary public URLs. Check the `Authorization: Bearer ${process.env.CRON_SECRET}` header Vercel sends, or anyone can trigger the job. Compare it in constant time, so the response time doesn't give the secret away a character at a time: `crypto.timingSafeEqual` on two Buffers, after checking their lengths match (it throws on different lengths). The same applies to any shared secret or API key the server checks. A plain `===` on a secret is **minor**. Unprotected cron that sends email or changes data: **major**.
- **GraphQL introspection, Swagger and OpenAPI pages** in production: turn them off unless the API is public by design. **Minor.**
- **Admin panels** sit behind auth and a role check, and ideally on a path that's not guessable. That isn't a control on its own.

## 4. What the server leaks

- **Source maps in production** publish the original source, comments and all. Turn them off (Vite `build.sourcemap: false`, the default; Next.js `productionBrowserSourceMaps: false`, the default), or upload them privately to an error tracker and don't serve them. Public: **minor**, or a **blocker** if they contain secrets.
- **Stack traces and raw errors** in API responses (`res.status(500).json({ error: err.message, stack: err.stack })`): return a plain message and log the detail on the server. **Minor**, or **major** if they expose SQL, hosts or keys.
- **Files that shouldn't be served:** `.env*`, `.git/`, `*.bak`, `*.sql` dumps, `supabase/`, `node_modules/` or the whole project in a static site's publish folder. A static site whose publish directory is the repo root is the usual cause. Anything with secrets or data served: **blocker**.
- **Directory listings** turned on.
- **`robots.txt` isn't access control.** Listing `/admin` in it advertises it.

## 5. Domains and HTTPS

- **HTTPS everywhere,** with HTTP redirecting to HTTPS. Vercel and Netlify do this automatically for their domains and connected custom domains. Check old domains and subdomains still point somewhere you control.
- **Dangling DNS:** a CNAME pointing at a deleted Vercel, Netlify, Heroku or S3 project can be claimed by someone else, who then serves content on your subdomain. Check DNS records against live projects. **Major** if found.
- **Production on the custom domain only.** The `*.vercel.app` production alias is public too. Redirect it to the custom domain if the owner prefers.

## 6. Staging and production apart

- **Separate Supabase or Firebase projects** for production and everything else. One database shared by staging and production means a staging bug can damage production data. **Major** where staging has looser access.
- **Test accounts and seed data** never in production, or clearly flagged and without admin rights.
- **Local `.env` files** point at development projects by default, not production.

## 7. Who has the keys to the house

Mark these `manual` and give the owner the list:

- **Team members** on Vercel or Netlify, Supabase, GitHub, Stripe and the domain registrar: only people who still need access, with the lowest role that works.
- **MFA on all of them** (`sec-auth`, section 7).
- **Deploy hooks and API tokens:** listed, scoped and rotated if anyone who had them has left.
- **The domain registrar** account has MFA and registrar lock. Losing the domain loses everything.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| Production secrets not used in Preview/Development | Major | A02 |
| Secrets stored as write-only values (owner confirms) | Minor | A02 |
| Preview deployments protected, or on test data only | Blocker (prod data) / minor | A02 |
| No debug, seed, reset or env routes in production | Blocker | A02 |
| Cron endpoints check `CRON_SECRET` | Major | A01 |
| No public source maps | Minor | A02 |
| No stack traces or raw errors in responses | Minor | A10 |
| No `.env`, `.git`, dumps or project files served (probed) | Blocker | A02 |
| API docs and introspection off unless public by design | Minor | A02 |
| HTTPS enforced on every domain | Major | A04 |
| No dangling DNS records | Major | A02 |
| Staging and production use separate data projects | Major | A02 |
| Hosting, database, code, payment and DNS accounts: least access and MFA (owner confirms) | Major | A07 |

---

## Review output format

```
## Deployment review: <project>

### Environments
| Env | URL | Protected | Data | Keys |
| --- | --- | --- | --- | --- |
| Production | app.example.co.uk | n/a | prod | live |
| Preview | *-team.vercel.app | Vercel Auth | prod ← | live ← |

### Found
- [Major] Preview uses production SUPABASE_URL and STRIPE_SECRET_KEY
- [Blocker] api/seed.ts runs in production and truncates tables
- [Major] vercel.json cron /api/digest has no CRON_SECRET check

### Fixed
- api/seed.ts removed (moved to scripts/seed.ts, run locally only)
- api/digest.ts checks the bearer CRON_SECRET

### Needs the owner
- Create a staging Supabase project and set Preview env vars to it and to Stripe test keys
```
