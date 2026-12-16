<img src="assets/mascot.svg" alt="The security agent: a padlock in a black suit, hat and sunglasses" width="150" align="right">

# <img src="assets/logo.svg" alt="" width="40" align="top"> Claude security skills

For anyone building sites and tools with Claude: dashboards on Supabase, internal apps on Vercel, anything that takes payments. They usually work. Whether they're safe is a different question, and "it works" tells you nothing about it. The holes in vibe-coded apps are nearly always the same few: a secret key shipped to the browser, a Supabase table with row-level security off, an API route that returns any record you ask for by id, a Stripe webhook nobody verifies.

These skills are those checks, written for Claude Code. You don't need to be a developer to use them. Point Claude at a project and it reads the code, lists every problem with its file and line, fixes what's safe to fix, proves the fixes against your own local or staging deployment, and scores it. At the end there's a report card you can show a client or a manager: what was checked, what passed, and what's still open.

The rules lean on OWASP and the vendors' own documentation, and each skill links its sources inline. They were checked in December 2026. Platforms change, so follow the link before you build on a detail.

**[See the skills and a sample report card →](https://christiancato.github.io/claude-security-skills/)**

## The skills

| | Skill | What it looks at |
| --- | --- | --- |
| **Start here** | [`sec-review`](skills/sec-review/SKILL.md) | Runs everything below in order, scores each area out of 100 before and after, and writes a report card with the next three fixes |
| Secrets | [`sec-secrets`](skills/sec-secrets/SKILL.md) | Keys in the browser bundle (`VITE_`, `NEXT_PUBLIC_`), `.env` files and secrets in git history, what to rotate first |
| Data | [`sec-database`](skills/sec-database/SKILL.md) | Supabase RLS on every table, policies that check the owner, `user_metadata`, views and functions that skip RLS, storage buckets, Firebase rules |
| Identity | [`sec-auth`](skills/sec-auth/SKILL.md) | How the server decides who you are (`getClaims`, not `getSession`), sign-up, reset links, redirect URLs, sessions, MFA |
| Identity | [`sec-access`](skills/sec-access/SKILL.md) | IDOR and roles: every query filtered by owner, admin checks on the server, mass assignment, exports and file links |
| Input | [`sec-input`](skills/sec-input/SKILL.md) | Validation, SQL and filter injection, XSS, open redirects, SSRF, path traversal and file uploads |
| Input | [`sec-ai`](skills/sec-ai/SKILL.md) | Model keys, prompt injection, model output rendered as HTML, tools with too much access, spend caps |
| Edge | [`sec-headers`](skills/sec-headers/SKILL.md) | CSP built from what the page loads, HSTS, clickjacking, the rest of the headers, and CORS |
| Edge | [`sec-abuse`](skills/sec-abuse/SKILL.md) | Rate limits, bots, forms that can spam other people, and billing alerts on every paid service |
| Money | [`sec-payments`](skills/sec-payments/SKILL.md) | Prices set on the server, webhook signatures on the raw body, fulfilment from webhooks, idempotency |
| Supply | [`sec-dependencies`](skills/sec-dependencies/SKILL.md) | `npm audit`, the 2025 and 2026 Next.js and React advisories, made-up package names, lockfiles, CI |
| Privacy | [`sec-privacy`](skills/sec-privacy/SKILL.md) | UK GDPR and PECR, including the 2026 cookie exemptions, retention, personal data in logs, the privacy notice |
| Deploy | [`sec-deploy`](skills/sec-deploy/SKILL.md) | Env vars per environment, preview deployments, debug and seed routes, source maps, cron secrets |
| Simple to check | [`sec-simplicity`](skills/sec-simplicity/SKILL.md) | Whether a developer could read and check the code: dead code and old copies, unused packages, security checks copied in several places, files too big to follow, AI leftovers in comments and logs |
| Resilience | [`sec-resilience`](skills/sec-resilience/SKILL.md) | Security logging and alerts, failing closed, backups, an incident plan, `security.txt`, SPF, DKIM and DMARC |
| AI access | [`sec-agents`](skills/sec-agents/SKILL.md) | What Claude and other agents connected to the project could read and change: permissions, connectors, CLI logins and token scopes, whether anything reaches production without a person, secrets in notes, prompt injection |
| Claude setup | [`sec-setup`](skills/sec-setup/SKILL.md) | The instructions Claude follows, its memory, installed skills, plugins and hooks, and the local folders: secrets or personal data in them, instructions that weaken safety or hide something, third-party code, stale copies of a project |
| Ops | [`sec-ops`](skills/sec-ops/SKILL.md) | What would be lost if the laptop died: unpushed work, data and config that exist only locally or in a dashboard, whether a fresh clone builds, who owns the accounts |
| Testing | [`sec-probe`](skills/sec-probe/SKILL.md) | A small script that tests findings against your own deployment only, and refuses anything else |

Each skill ends with a checklist that feeds the report card, mapped to the [OWASP Top 10:2025](https://top10.owasp.org/2025/).

Accessibility isn't scored here, because [`ui-accessibility`](https://github.com/ChristianCato/claude-ui-skills/blob/main/skills/ui-accessibility/SKILL.md) in claude-ui-skills already does it properly. If it's installed, `/sec-review` offers to run it afterwards and adds its score to the report.

## Day to day

You don't have to name the skills; Claude picks them when a request fits. Some of the jobs they cover:

| When | Ask Claude | Runs |
| --- | --- | --- |
| Before you share a link or put real data in | "Is this safe to put real data in?" | `/sec-review` |
| Adding sign-in or user accounts | "Check how sign-in and permissions work, and that users can't see each other's data." | `sec-auth`, `sec-access` |
| Building on Supabase | "Check my Supabase tables and policies." | `sec-database` |
| Taking payments | "Check the Stripe integration." | `sec-payments` |
| Adding an AI feature | "Check the chatbot can't be talked into leaking data or running up a bill." | `sec-ai`, `sec-abuse` |
| A key might have leaked | "I pasted a key into the code last week. What do I rotate?" | `sec-secrets` |
| Handing the code to a developer, or it feels bloated | "Make this code simple enough for a developer to check." | `sec-simplicity` |
| Connecting Claude to GitHub, Vercel or Supabase | "What could Claude change with this setup?" | `sec-agents`, `sec-setup` |
| Someone leaves, or a laptop dies | "What would we lose if this laptop died tomorrow?" | `sec-ops` |
| A scanner or a client flags missing headers | "Fix the security headers." | `sec-headers` |
| Anything live, once a month | `/sec-review` again, to see the trend | All of them |

## sec-review: one command, a score and a report card

<img src="assets/previews/report-card.png" alt="A security review report card: overall score 95, Safe to ship, seventeen area scores with before and after, and a grid of the OWASP Top 10 with what was checked under each" width="100%">

`/sec-review` maps the app first: where code runs, where data comes in, which secrets it uses, and who must never see whose data. Then it runs the skills in order, starting with the ones that leak data. Each area is scored out of 100 before and after. A blocker costs 15 points and a polish item 1, and the overall score is a weighted average in which secrets, database and access control count most.

The score can't hide a hole:

- **Any blocker still open makes the verdict "Not ready"**, whatever the number.
- **Any major still open caps it at "Nearly there".**

| Overall | Verdict |
| --- | --- |
| 90–100 | Safe to ship |
| 75–89 | Nearly there |
| 60–74 | Needs work |
| Below 60 | Not ready |

The report card lists every check that ran, not just the failures, grouped under the OWASP Top 10, so someone reading it can see how much was looked at. It also says what wasn't covered. Open `report.html?public` for the version to share. That hides file paths and the details of anything still open, because a full list of open findings is a map for an attacker.

It never says "secure". A review shows what was checked on a given commit and what passed. It isn't a penetration test, and it goes out of date as the code changes. The card says that in its footer.

## sec-agents: what could an AI with your setup do?

People building with Claude usually have far more connected than the app itself: GitHub logged in on the laptop, Vercel and Supabase as connectors, often email, a CRM or an ad account too. The app can be locked down while the setup around it is wide open.

`sec-agents` first works out what it can check on your machine. That means the Claude Code settings, the connectors in the session, and whether `gh`, `vercel` or `supabase` are installed and logged in. It uses them only to read: who am I, which scopes, which branches are protected. It never deploys, pushes or sends anything to "test" access. Then it maps every route an agent has into your code and data, and ends with plain sentences about what an agent could do today and after the fixes. For example: "push to `main`, which deploys to production, with no review" or "run any SQL on the production database through the connector".

On the first real setup it was run on, the first finding was that GitHub Free doesn't allow branch protection on private repos. Every private repo that Vercel deploys from `main` was one agent push away from production.

## sec-probe: test against your own deployment, nothing else

Reading code finds most problems, and a probe proves them. `probe.mjs` is a single Node file with no dependencies. It runs five kinds of check, all light:

- **`scan`** checks headers and CORS, exposed `.env` and `.git` files, public source maps, and secret keys in the JavaScript a visitor downloads.
- **`rls`** reads one row from each Supabase table using only the public key, which shows exactly what a stranger can see.
- **`idor`** fetches user A's record with user B's token.
- **`rate`** checks whether login, sign-up, a code check or the AI chat ever says no.
- **`send`** sends one test request, or up to 20 at the same moment to show a race, such as a single-use coupon redeemed ten times.

It refuses any host that isn't `localhost`, `*.test` or a host you name with `--allow-host`, before it sends a single request. The skill tells Claude never to point it at a site you don't own, including the APIs your app calls.

```bash
node skills/sec-probe/probe.mjs --self-test
node skills/sec-probe/probe.mjs scan --url http://localhost:4173
```

### The 15-minute attacker checklist

`sec-review` includes the attacks people try first on a vibe-coded app: stored XSS through a username, changing the id in a URL, an open `/admin` route, an API key in the bundle, prompt injection, making yourself admin at sign-up, a price set by the browser, a fake payment webhook, redeeming a coupon many times at once, ordering -1 items, brute-forcing a login code, reading a Supabase table with the public key, keys in git history, uploading a file that isn't an image, and spamming the AI chat to run up the bill. Each one maps to the skill that fixes it and, where it can, to a `sec-probe` command for your local or staging deployment.

## Second opinions

Another reviewer misses different things. All optional, checked December 2026:

- Claude Code's built-in [`/security-review`](https://code.claude.com/docs/en/commands) reviews the changes on your branch. Reads code only.
- [anthropics/claude-code-security-review](https://github.com/anthropics/claude-code-security-review) (MIT) runs that kind of review on every pull request. Reads code only; use it on pull requests from people you trust.
- [Trail of Bits skills](https://github.com/trailofbits/skills) (CC-BY-SA-4.0): security skills for Claude Code, such as `insecure-defaults` and `static-analysis`.
- [Shannon](https://github.com/KeygraphHQ/shannon) (AGPL-3.0): an autonomous pentester that runs real exploits against a running app.

Anything that tests a running app, Shannon included, goes only at your own local or staging deployment with test accounts and disposable data. Never production, and never a site you don't control.

## Tried on a real app

`/sec-review` was tried on a real internal tool: a Vite and Supabase app with two Vercel functions and a cron job. It went from 95 to 98. It added the security headers and the probe confirmed them, it tightened the database access function, and the end-to-end tests in CI now cover the database changes.

It stopped at **Nearly there**, not "Safe to ship". One thing depended on a dashboard setting that the code couldn't show, so the review left it open and asked the owner to check it rather than guess. That's the behaviour you want.

## Install

**As a plugin.** Run these inside Claude Code:

```
/plugin marketplace add ChristianCato/claude-security-skills
/plugin install security-skills@claude-security-skills
```

**By hand.** Copy the folders into your personal skills folder so they work in every project:

```bash
git clone https://github.com/ChristianCato/claude-security-skills
cp -r claude-security-skills/skills/* ~/.claude/skills/
```

On Windows the folder is `%USERPROFILE%\.claude\skills`. If you only want the skills in one project, copy them into that project's `.claude/skills` folder instead. Restart Claude Code afterwards so it picks them up. The probe needs Node 18 or later.

## Use

You don't have to name the skills. Claude loads them when a request fits:

> Is this app safe to put real client data in?

> Check my Supabase policies

> Review the Stripe webhook before launch

Or call one by name, like `/sec-database` or `/sec-headers`. For the whole set, scored, use `/sec-review`. It will ask which local or staging URL it may test, and it won't test anything else.

## Make them yours

Each skill is one Markdown file. Severities and weights are defaults, and the skills tell Claude to say why when it departs from them. If your team has a rule (say, every table needs an `org_id` policy, or a CSP you always start from), add it to the matching `SKILL.md` and the next review follows it.

```
claude-security-skills/
├── skills/
│   ├── sec-review/         SKILL.md, report-template.html
│   ├── sec-probe/          SKILL.md, probe.mjs
│   ├── sec-setup/          SKILL.md, scan_setup.py
│   └── sec-*/              SKILL.md for each of the seventeen areas
├── index.html              the page at christiancato.github.io/claude-security-skills
├── assets/                 logo, mascot and previews
└── .claude-plugin/         plugin and marketplace manifests
```

---

If a rule here is wrong, out of date, or has made something worse for you, open an issue. If you've found a security problem in this repo itself, see [`security.txt`](.well-known/security.txt).

These skills sit alongside three other repos: [claude-ui-skills](https://github.com/ChristianCato/claude-ui-skills) for how a page looks and reads, [claude-qa-skills](https://github.com/ChristianCato/claude-qa-skills) for whether it works and the numbers are right, and [claude-ppc-skills](https://github.com/ChristianCato/claude-ppc-skills) for recruitment PPC.

[Christian Cato](https://github.com/ChristianCato). MIT licence, so use it however you like.
