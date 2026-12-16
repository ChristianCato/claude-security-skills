---
name: sec-resilience
description: Make apps built with Claude ready for when something goes wrong. Covers security logging (logins, permission failures, admin actions) and alerts, error handling that fails safely, backups and a tested restore, a short incident and breach plan (including the ICO 72-hour rule), security.txt so people can report problems, and email domain authentication (SPF, DKIM, DMARC) so nobody can send mail as you. Use before launch, when asked about logging, monitoring, backups, incident response, security.txt or email spoofing, or as part of sec-review.
---

# Resilience

The other skills try to stop things going wrong. This one assumes something will, and asks four questions:

1. Would you know?
2. Could you see what happened?
3. Could you get the data back?
4. Would people know how to tell you?

Most vibe-coded apps answer no to all four. Fixing that is cheap, and it's what turns a bad day into a bad hour.

Facts below were checked against OWASP, RFC, NCSC, Google and ICO sources in December 2026. OWASP 2025 has categories for both halves of this: [A09 Security Logging and Alerting Failures](https://top10.owasp.org/2025/) and A10 Mishandling of Exceptional Conditions.

## How to use this skill

1. **Look for logging:** `console.log` and `console.error` in API routes, any logger (pino, winston), log drains in `vercel.json` or the dashboard, error trackers, and Supabase audit logs.
2. **Look for backup and restore:** Supabase plan and point-in-time recovery, database dumps, storage backups.
3. **Check the public side:** `curl -s https://<domain>/.well-known/security.txt`, and DNS records for SPF, DKIM and DMARC (`nslookup -type=txt <domain>`, `nslookup -type=txt _dmarc.<domain>`).
4. Fix what's in code, give the owner the rest, and report.

---

## 1. Log the events that matter

([OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html))

- **Log these, server-side:**
  - logins, failures and lockouts
  - password and email changes
  - MFA changes
  - access denied (401 and 403) and rate-limit hits (429)
  - admin actions: role changes, deletions, refunds, exports
  - webhook signature failures
  - validation failures on sensitive routes
- **Each entry includes:** time, event, user id (not email if avoidable), IP, route and outcome. Structured JSON, so it can be searched.
- **Never log** passwords, tokens, keys, full card numbers or full request bodies (`sec-privacy`, section 4).
- **Keep logs somewhere that outlives the request.** Vercel runtime logs are kept only briefly on most plans. A log drain (Axiom, Better Stack, Datadog and others) or a Postgres `audit_log` table keeps them longer. No security-relevant logging at all: **major**.
- **Audit tables** for admin actions are written by the server and can't be updated or deleted by app users (RLS: insert only by the service, no update or delete).

## 2. Alerts

- **Someone gets told** when it matters. Examples:
  - a spike in failed logins or 401s
  - 5xx errors above normal
  - webhook signature failures
  - spend jumps (`sec-abuse`)
  - a new admin user created
- **Start small:** an error tracker emailing on new errors, plus uptime monitoring on the home page and one API route. A log drain with two or three alert rules is plenty. Nothing at all: **minor**.

## 3. Fail safely

- **Errors deny.** A `try/catch` around an auth or permission check that carries on when the check throws is a **blocker** where it guards private data. Check every `catch` block near auth code.
- **Plain messages to the user,** with the detail in the server log (`sec-deploy`, section 4).
- **Timeouts and retries** on third-party calls, so an outage at the email provider doesn't take the whole app down.
- **Webhooks and jobs are retry-safe** (`sec-payments`, section 2).

## 4. Backups and restore

- **Production data is backed up** on a schedule, and the owner knows how far back they can go. Supabase Pro has daily backups, and point-in-time recovery is an add-on. The free plan has no downloadable backups, so a scheduled `supabase db dump` or `pg_dump` to separate storage is the minimum. No backups of production data: **major**.
- **Storage files** (uploads) are backed up too, or the owner accepts they aren't. Database backups don't include them.
- **A restore has been tried at least once,** into a scratch project. An untested backup is a hope. Mark `manual`.
- **Backups follow retention rules** (`sec-privacy`, section 3) and are protected like production data.
- **Code and config** can be redeployed from git alone: env var names documented in `.env.example`, migrations in the repo.

## 5. An incident plan on one page

Write `SECURITY-INCIDENTS.md` in the repo (or a private doc) with:

1. **Who does what:** who decides, who fixes, who talks to users. For a solo builder, that's one name and a backup person.
2. **First hour:** revoke and rotate the keys involved (`sec-secrets`, section 5), take the affected feature offline or put the app in maintenance mode, and save the logs.
3. **Is it a personal data breach?** If it's likely to risk people's rights, report it to the ICO within 72 hours of becoming aware, where feasible. Tell the people affected without undue delay if the risk is high. Record every breach, even ones you don't report ([ICO: personal data breaches](https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/personal-data-breaches-a-guide/)).
4. **Contacts:** the hosting, database and payment providers' support routes, and the ICO's breach reporting page.
5. **Afterwards:** what happened, the fix, and what stops it happening again.

No plan: **minor**. Write a draft from this template and let the owner fill in names.

## 6. Let people report problems: security.txt

- **Publish `/.well-known/security.txt`** so researchers know where to send what they find ([RFC 9116](https://www.rfc-editor.org/rfc/rfc9116)). `Contact` and `Expires` are required. Serve it over HTTPS as `text/plain`:
  ```
  Contact: mailto:security@example.co.uk
  Expires: 2027-12-31T23:59:59.000Z
  Preferred-Languages: en
  Policy: https://example.co.uk/security
  ```
- **For Vite or Next.js,** put it in `public/.well-known/security.txt`. Set a calendar reminder before `Expires`. Missing: **minor**.
- **The contact address works** and someone reads it.

## 7. Email domain authentication

Anyone can send email claiming to be from your domain unless DNS says otherwise. That matters for phishing your users, and for whether your own password reset emails arrive.

- **SPF:** one TXT record on the sending domain listing the services allowed to send (`v=spf1 include:_spf.google.com include:amazonses.com ~all`). Only one SPF record per domain.
- **DKIM:** turned on for each sending service (Google Workspace, Microsoft 365, Resend, Postmark, SendGrid, Supabase custom SMTP), with the records it gives you.
- **DMARC:** a TXT record at `_dmarc.<domain>`. Start with `v=DMARC1; p=none; rua=mailto:…` to collect reports, then move to `p=quarantine` and `p=reject` once legitimate mail passes ([NCSC email security and anti-spoofing](https://www.ncsc.gov.uk/collection/email-security-and-anti-spoofing)).
- **Bulk senders must have all three:** Gmail requires SPF, DKIM and DMARC from anyone sending 5,000 or more messages a day to Gmail users ([Google sender guidelines](https://support.google.com/a/answer/81126)).
- **Domains that never send email** get `v=spf1 -all` and `v=DMARC1; p=reject;` so they can't be spoofed either.
- No DMARC on a domain the app sends from: **minor**. No SPF or DKIM, so reset emails land in spam or the domain is trivially spoofed: **major**. DNS changes are the owner's; give them the exact records.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| Auth events, access denials and admin actions logged server-side | Major | A09 |
| Logs kept beyond the platform default (drain or audit table) | Minor | A09 |
| No secrets or personal data in logs | Major | A09 |
| Audit log can't be changed by app users | Minor | A09 |
| Alerts on errors, auth failure spikes and spend (owner confirms) | Minor | A09 |
| Errors in auth and permission checks deny access | Blocker | A10 |
| Third-party calls have timeouts | Minor | A10 |
| Production database backed up on a schedule | Major | A10 |
| Uploaded files backed up or the gap accepted | Minor | A10 |
| Restore tested (owner confirms) | Minor | A10 |
| Incident plan written, with the 72-hour breach rule | Minor | A09 |
| `security.txt` published with Contact and Expires | Minor | A02 |
| SPF and DKIM on every sending domain | Major | A02 |
| DMARC published, heading to quarantine/reject | Minor | A02 |
| Non-sending domains locked down | Polish | A02 |

---

## Review output format

```
## Resilience review: <project>

### Found
- [Blocker] lib/auth.ts:31 catch block returns { allowed: true } when the role lookup fails
- [Major] No backups: Supabase free plan, no dumps
- [Minor] No security.txt; no DMARC on example.co.uk

### Fixed
- lib/auth.ts fails closed; logs auth.denied and auth.error as JSON with user id, IP and route
- public/.well-known/security.txt added (expires 2027-12-31)
- SECURITY-INCIDENTS.md drafted; names left for the owner

### Needs the owner
- Nightly pg_dump via GitHub Action to private storage, or upgrade for daily backups; try one restore
- DNS: add _dmarc TXT "v=DMARC1; p=none; rua=mailto:dmarc@example.co.uk"; DKIM for Resend
```
