---
name: sec-review
description: Run every Claude security skill over a website or app in the right order, score each area out of 100 before and after fixing, and produce one combined report plus a shareable HTML report card that shows what was checked and what passed. Covers secrets, Supabase and Firebase database rules, authentication, access control and IDOR, input and uploads, AI features, headers and CORS, abuse and rate limits, payments, dependencies, privacy and GDPR, deployment, resilience, operations (work, data and config that exist only on one machine or in a dashboard), AI access (what Claude and other agents connected to the project can read and change), and the Claude setup itself (instructions, memory, skills, hooks and local folders). Offers the accessibility check from claude-ui-skills alongside. Use when asked for a security review or audit, "is this safe", "check my app before launch", to get something ready to ship or show a client, or when the user types /sec-review.
---

# Security review

One command for the whole set. It reads the whole codebase, runs each area skill, fixes what's safe to fix, tests the fixes against the owner's own deployment, and scores each area before and after. At the end there's a report card the owner can show people.

Be clear about what it proves. A review shows what was checked and what passed on a given commit. It doesn't make an app unbreakable, and it goes out of date as the code changes. The report card says this in its footer, and you say it in the chat report. Never write "secure", "fully secure", "bank-grade" or "hack-proof" anywhere.

## How to run it

1. **Map the app.** Read the README, `package.json`, the framework config, `vercel.json` or `netlify.toml`, `supabase/` or `firebase.json`, every API route or server function, and `.env.example`. Write down:
   - The stack, and where code runs: browser, server, edge or database.
   - Every place data comes in: forms, API routes, webhooks, uploads, AI prompts.
   - Every secret the app uses, and where each one is read.
   - Who the users are and what one user must never see of another's data.
   - The deployments: local, preview, staging, production, with their URLs.
   - What lives outside the repo: run the git sweep from `sec-ops` section 1 and list the project folder including ignored files, so data and work that exist only on this machine are found early.

   This map decides which areas apply. An app with no payments marks Payments `null` (not used) rather than 100.
2. **Agree the test targets.** Ask the owner for the local URL and, if they want live checks, a staging URL they own. Only hosts the owner names go to `sec-probe` (see that skill). Never probe production unless the owner says so in chat and it's their site. Never probe a third-party site.
3. **Score before changing anything.** Go through every area below, list findings with file:line and severity, and score each one using section 1. Run `node <sec-probe>/probe.mjs scan --url <local>` once and keep the output as `.sec-review/probe-before.txt`.
4. **Run the skills in this order,** applying each one's safe fixes before moving on. The order puts what leaks data first, and later passes depend on earlier ones:
   1. `sec-secrets`: a leaked key makes everything else moot, and rotation takes the owner time, so start it early
   2. `sec-database`
   3. `sec-auth`
   4. `sec-access`
   5. `sec-input`
   6. `sec-ai` (if the app calls a model)
   7. `sec-payments` (if it takes money)
   8. `sec-abuse`
   9. `sec-headers`
   10. `sec-dependencies`
   11. `sec-deploy`
   12. `sec-privacy`
   13. `sec-resilience`
   14. `sec-simplicity`: after the fixes are in, so the clean-up covers the new code too, and a developer can check the result
   15. `sec-ops`: checks that everything the other passes changed is committed, documented and rebuildable
   16. `sec-agents`: asks what an AI with this setup's access could do to everything the other passes protect
   17. `sec-setup`: last, because it reviews the instructions, memory, skills and folders the whole review ran inside
5. **Prove the fixes.** Re-run the `sec-probe` checks that apply (`scan`, `rls`, `idor`, `rate`) against the local or staging target, and save the output as `.sec-review/probe-after.txt`. A fix to access control isn't done until the IDOR probe with two test accounts says so.
6. **Score again** the same way.
7. **Write the report** in chat (format at the end), **and the HTML report card** (section 4).
8. **Save the scores to history** (section 5).

If the owner only wants a score with no changes, do steps 1 to 3 and 7 to 8, and fill only the `after` scores.

## What "safe fix" means here

Apply without asking:
- Code changes in the repo that don't change what a legitimate user can do: a missing ownership check, a validation schema, escaping, headers, a webhook signature check, a server-only env var.
- A new migration file that turns on RLS and adds policies. Write it and tell the owner to apply it. Don't run migrations against a hosted database yourself unless they ask.

Ask first, and list it under "Needs the owner":
- Anything outside the repo: rotating keys, Vercel or Supabase dashboard settings, DNS records, purging git history, force-pushing.
- Anything that could lock users out or lose data: changing auth providers, deleting rows, tightening a policy that a live feature depends on.
- Upgrading a dependency across a major version.

---

## 1. How each area is scored

Every area starts at 100. Each finding takes points off by severity:

| Severity | Points | What it means | Examples |
| --- | --- | --- | --- |
| **Blocker** | −15 | A stranger can take data, money or control today with no special access | Service-role or secret key in the browser bundle; a table with RLS off; any logged-in user can read anyone's invoices; Stripe webhook not verified; `.env` served publicly |
| **Major** | −8 | Exploitable with some effort, or a blocker waiting to happen | No rate limit on login or sign-up; CORS reflecting any origin with credentials; XSS through `dangerouslySetInnerHTML` on user content; secrets in git history; preview deployments public with production data |
| **Minor** | −3 | Weakens defence in depth | No CSP; session cookies without `SameSite`; verbose error messages; no `security.txt`; dependencies with moderate advisories |
| **Polish** | −1 | Small hygiene item | `X-Powered-By` header; a missing `Permissions-Policy`; an unused env var still set |

The floor is 0. Severity follows impact, not effort to fix. The same issue gets the same severity every time. A score of 100 means you looked hard and found nothing, not that you didn't look. When a finding could sit in two areas, put it in the one whose skill fixes it, and count it once.

**Overall** is the weighted average of the areas that apply:

| Area | Weight | Skill |
| --- | --- | --- |
| Secrets | 15 | `sec-secrets` |
| Database | 15 | `sec-database` |
| Access control | 15 | `sec-access` |
| Authentication | 10 | `sec-auth` |
| Input and uploads | 10 | `sec-input` |
| AI features | 5 | `sec-ai` |
| Headers and CORS | 5 | `sec-headers` |
| Abuse and limits | 5 | `sec-abuse` |
| Payments | 5 | `sec-payments` |
| Dependencies | 5 | `sec-dependencies` |
| Privacy | 5 | `sec-privacy` |
| Deployment | 5 | `sec-deploy` |
| Resilience | 5 | `sec-resilience` |
| Simple to check | 5 | `sec-simplicity` |
| Operations | 10 | `sec-ops` |
| AI access | 10 | `sec-agents` |
| Claude setup | 5 | `sec-setup` |

Weights are relative. Areas that don't apply drop out and the rest scale up to fill the gap.

## 2. What the overall score means

| Score | Verdict | Meaning |
| --- | --- | --- |
| 90–100 | **Safe to ship** | Nothing found that a stranger could use. What's left is defence in depth. |
| 75–89 | **Nearly there** | No easy way in found, but gaps an attacker with time would look for. |
| 60–74 | **Needs work** | Real weaknesses. Fine for a private demo, not for real users' data. |
| Below 60 | **Not ready** | Data or money is exposed. Don't put real users on it. |

**Gates.** The score alone can't hide a hole:
- **Any blocker still open makes the verdict Not ready**, whatever the score.
- **Any major still open caps the verdict at Nearly there.**

The report card applies both gates on its own from the `left` list.

## 3. What to do next

After the after-scores, list **the three fixes that would add the most points** to the overall score, with the points each is worth (severity points × the area weight ÷ the sum of the weights that apply, rounded up). Open blockers always come first, whatever their points. These are usually items that need the owner: rotating a key, a dashboard setting, a decision about what should be public.

## 4. The HTML report card

Copy [`report-template.html`](report-template.html) from this skill's folder into the project as `.sec-review/report.html`. Replace the JSON inside `<script id="report-data" type="application/json">` with this review's data, keeping the same shape:

```json
{
  "project": "Northline Shifts",
  "page": "Web app and API",
  "url": "https://staging.northline.example",
  "date": "2026-12-16",
  "commit": "4f2a91c",
  "stack": ["Vite", "React", "Supabase", "Vercel functions"],
  "scope": {
    "method": "Code review of the whole repository and git history, plus sec-probe checks against the targets below",
    "tested": ["http://localhost:5173"],
    "excluded": ["Supabase dashboard settings not visible in code", "A manual penetration test"]
  },
  "before": { "secrets": 40, "database": 25, "access": 54, "auth": 78, "input": 82, "ai": null, "headers": 47, "abuse": 60, "payments": null, "dependencies": 73, "privacy": 66, "deploy": 62, "resilience": 55, "simplicity": 64, "ops": 60, "agents": 45, "setup": 70 },
  "after":  { "secrets": 100, "database": 97, "access": 100, "auth": 94, "input": 97, "ai": null, "headers": 95, "abuse": 89, "payments": null, "dependencies": 97, "privacy": 89, "deploy": 92, "resilience": 82, "simplicity": 97, "ops": 89, "agents": 92, "setup": 94 },
  "metrics": [ ["Tables with RLS off", "4", "0"], ["Secrets in client bundle", "2", "0"] ],
  "checks": [ { "category": "database", "owasp": "A01", "text": "RLS enabled on every exposed table", "result": "fixed" } ],
  "fixed": [ { "category": "secrets", "text": "service_role key moved server-side", "where": "src/lib/admin.ts:3" } ],
  "left":  [ { "category": "privacy", "severity": "minor", "text": "Analytics loads before consent", "why": "Owner is choosing a consent tool" } ],
  "next":  [ { "category": "privacy", "text": "Load analytics only after consent", "points": 1 } ],
  "history": [ { "date": "2026-11-20", "overall": 52 } ]
}
```

- Area keys are `secrets`, `database`, `access`, `auth`, `input`, `ai`, `headers`, `abuse`, `payments`, `dependencies`, `privacy`, `deploy`, `resilience`, `simplicity`, `ops`, `agents` and `setup`. Use `null` for an area that doesn't apply.
- `checks` is the coverage list people will read. Include every check from each skill's checklist that applies, not only the failures, so the card shows the breadth of what was looked at. `result` is `pass`, `fixed`, `fail` (still open), `manual` (needs a person to confirm, such as a dashboard setting) or `na`. `owasp` is the [OWASP Top 10:2025](https://top10.owasp.org/2025/) category; each skill's checklist gives it.
- `left` items carry a `severity`, which drives the gates.
- Leave `before` out if there was no before pass.

### Area drill-downs

Clicking an area card opens a plain-English breakdown of that score. It is built from `details`, one entry per area you scored, keyed by area. Fill it for every scored area, not just the ones with problems:

```json
"details": {
  "database": {
    "summary": "One or two plain sentences: what was wrong and what is true now.",
    "looked_at": ["Every table in supabase/migrations and whether RLS is on", "A probe run reading each table with the public key"],
    "deductions": [
      { "severity": "blocker", "points": 15, "status": "fixed", "text": "RLS was off on invoices, so the public key read every invoice", "where": "supabase/migrations/0004_invoices.sql:1", "snippet": "create table invoices (\n  id uuid primary key\n);" }
    ],
    "screenshot": "shots/database.png",
    "caption": "What the screenshot shows"
  }
}
```

- Write for someone who doesn't code. `looked_at` lists what you actually opened, ran or clicked, not what the skill could have checked.
- Each finding you scored is one deduction, with the same `severity` and `points` as section 1 and `status` `fixed` or `open`. The open points should add up to 100 minus the after score, and the fixed points to the gap from before; the card shows the sum and labels any shortfall as small items not listed, so a gap is visible.
- `snippet` is the real code at `where`, copied and trimmed to about eight lines, never paraphrased or invented. A `-`/`+` pair of lines works well for a before and after.
- `screenshot` is optional: a path relative to `report.html` for something visible, saved in `.sec-review/shots/`. Take it with the browser you tested in.
- The `?public` view hides every file path and, for open deductions, the text and snippet too, leaving only severity and points. `summary` and `looked_at` stay visible, so don't describe an open problem there in a way that helps someone use it.
- Never put a key, token, password or personal data in a snippet. Show the variable name and replace the value with `…`.

The template works out the overall score, the verdict and the gates, so the numbers can't disagree with each other.

**Sharing it.** Opening `report.html?public` gives the version to show people. It hides file paths, URLs and the details of anything still open, and shows only severity and area for those. Never send the full version outside the team while anything is open, because it's a map of how to get in. Open both versions in a browser to check them before you hand them over, and tell the owner where the file is.

## 5. History

Keep `.sec-review/history.json` in the project: an array of `{ "date", "commit", "overall", "scores" }`, one entry per review, newest last. Read it before writing the report card and pass earlier entries in as `history`. Add `.sec-review/probe-*.txt` to `.gitignore`, because probe output can contain hosts and partial keys. Keep `history.json` and `report.html` in the repo only if nothing is still open, or the repo is private.

## 6. Accessibility

Security and accessibility are both "can people use this safely", so owners often want them on one sheet. This skill doesn't score accessibility, so as not to keep a second copy of rules that would drift. If `ui-accessibility` (from [claude-ui-skills](https://github.com/ChristianCato/claude-ui-skills)) is installed, offer to run it after this review. Then add its score to the chat report as a separate line, and link its findings. If it isn't installed, mention it once and move on.

## 7. Sources

Each area skill cites its primary sources inline and says when they were checked. The common ones:

- [OWASP Top 10:2025](https://top10.owasp.org/2025/), which gives the categories on the report card
- [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/), for depth when an owner needs a formal standard
- [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/)

---

## Report format in chat

```
## Security review: <project> at <commit>

**52 → 93 · Safe to ship** (52 at the last review on 20 November)
No blockers or major issues open.

| Area | Before | After |
| --- | --- | --- |
| Secrets | 40 | 100 |
| Database | 25 | 97 |
| Access control | 54 | 100 |
| ... | | |
| Payments | not used | |

### Fixed
Grouped by skill, one line each with file:line, as each skill's own format.

### Proved by probe
- RLS: anon read refused on 9 of 9 tables (was 4 readable)
- IDOR: user B refused on /api/invoice/{id} (was 200)

### Needs the owner
- [Blocker] Rotate the Supabase service_role key; it was in the client bundle until today. Dashboard → Settings → API keys
- ...

### Left as is (with reason)
- ...

### Next three fixes
1. +1 · Privacy · Load analytics only after consent
2. ...

Report card: .sec-review/report.html (shareable view: report.html?public)
This review covers the code at <commit> and the targets listed. It isn't a penetration test or a guarantee.
```
