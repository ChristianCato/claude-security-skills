---
name: sec-ops
description: Check that a website or app built with Claude would survive the laptop dying or someone else taking over. Reads the repo and project folder for work and data that exist only on this machine (unpushed commits, local-only branches, stashes, untracked data files, SQLite or spreadsheets the app depends on, hard-coded local paths, files written to disk on serverless hosts), configuration that exists only in a dashboard (database schema, env vars, auth and storage settings), whether a fresh clone builds from the README, company tools held in personal accounts, free plans that pause or expire, and handover documentation. Use before handing a project over, before launch, when asked about ops, handover, "bus factor", backups of work or project setup, or as part of sec-review.
---

# Operations

Security asks whether a stranger can get in. Operations asks whether you can still run the thing next month. A lot of vibe-coded projects work only because one laptop holds:

- the spreadsheet the import reads
- three commits that never got pushed
- the SQL that was pasted into the Supabase dashboard
- the API key on the builder's personal account

None of that shows up in the app until the laptop is gone, or the builder is on holiday when it breaks.

Facts below were checked against Supabase, Vercel and GitHub documentation in December 2026.

## How to use this skill

1. **Sweep git** with the commands in section 1. They only read.
2. **List the project folder,** including ignored files: `git status --porcelain --ignored`, plus the top two levels of the folder. Look for data files, databases, exports, zips and handover notes that aren't in git.
3. **Search the code** for local paths, disk writes and local-only storage (section 2).
4. **Compare the repo with the live setup:** database schema against migrations, and env vars against `.env.example` (section 3). Reading the hosted database or the host's env list needs the owner's permission. List names only, never values.
5. **Try a fresh clone** into a scratch folder (section 4).
6. Fix what's in the repo, list the rest for the owner, and report. Never delete, move, commit or push the owner's files as part of this review. Say what you found and let them decide.

---

## 1. Work that exists only on this machine

```bash
git remote -v                                   # no remote at all?
git log --branches --not --remotes --oneline     # commits on no remote
git for-each-ref --format='%(refname:short) %(upstream:short)' refs/heads   # branches with no upstream
git stash list
git worktree list
git status --porcelain                           # uncommitted and untracked
```

- **No remote:** the whole project lives on one disk. **Major.** Suggest a private GitHub repo.
- **Unpushed commits or local-only branches** with real work: **major** if it's the version that's deployed or about to be, **minor** for experiments. List each branch with its last commit date, so the owner can push, merge or delete it.
- **Deployed from a branch nobody else has:** check the branch the host deploys from exists on the remote and matches. Vercel deploys from the connected Git branch, so a manual `vercel deploy` from a laptop can leave production running code that's in no repo. **Major** if production can't be rebuilt from the remote.
- **Stashes and old worktrees** are easy to forget. List them. **Polish** each.
- **Many stale branches** (dozens of `feature/*` merged or abandoned): **polish**. Suggest tidying up once the owner confirms they're merged.

## 2. Data that exists only on this machine

- **Data files the app or the business depends on,** sitting in the folder but not in git and not in the database: `.xlsx`, `.csv`, `.json` exports, `.zip`, `.db` and `.sqlite` files, `data/` folders listed in `.gitignore`. For each one, ask: is it a source the app reads, a one-off import, or a stray download? A source of truth that exists only here is **major**. Move it into the database or storage, or into a private repo if it's small and safe to keep there. Don't commit personal data to git (`sec-privacy`).
- **Absolute local paths in code:** `C:\Users\`, `/Users/`, `/home/`, `~/`, `file://`. Code that reads them works on one machine only. **Major** if production code depends on one, **minor** in scripts.
- **Writing to disk on serverless hosts.** Vercel functions have a read-only filesystem apart from `/tmp`, and `/tmp` disappears with the instance, so a SQLite file or uploads saved to disk are lost ([Vercel runtimes](https://vercel.com/docs/functions/runtimes)). App data written to disk on Vercel or Netlify functions is a **blocker**, because it will silently lose data. Use the database, Supabase Storage or Vercel Blob.
- **Browser storage as the only copy** of business data (`localStorage`, `IndexedDB`): each person sees their own copy, and clearing the browser deletes it. **Major** for shared or important data. Fine for preferences such as theme and layout.
- **Repos inside OneDrive, Dropbox or iCloud folders:** sync tools and `node_modules` or `.git` fight each other, and a conflict can corrupt the repo. **Minor.** Suggest a folder outside the synced area, with git as the backup.

## 3. Configuration that exists only in a dashboard

If it was clicked or pasted into a dashboard and isn't written down in the repo, nobody can rebuild it.

- **Database schema:** every table, column, policy, function, trigger, bucket and cron job should be in migration files (`supabase/migrations/` or a `sql/` folder, applied in a known order). With the owner's permission, compare the live schema (Supabase MCP `list_tables` and `list_migrations`, or `supabase db diff`) against the files. Anything live but not in the repo is drift. **Major** for tables, policies or functions; **minor** for indexes.
- **Env vars:** every variable the code reads (`process.env.X`, `import.meta.env.X`, `Deno.env.get`) is listed in `.env.example` with a comment saying where to get it. Missing `.env.example`: **minor**. Variables set on the host that no code reads: tidy them up (`sec-deploy`).
- **Host and service settings that matter:** auth settings, redirect URLs, storage buckets, cron schedules, webhooks (Stripe, Teams), DNS records. Keep them in code where the platform allows it (`vercel.json`, `supabase/config.toml`, migrations). Where it doesn't, list them in the README, under a heading such as "Settings that live in dashboards". **Minor** if missing.
- **Edge Functions or serverless code deployed but not in the repo:** **major**.

## 4. Can someone else rebuild it from the repo?

Try it in a scratch folder. This is the most telling check in this skill:

```bash
git clone <remote> /tmp/fresh && cd /tmp/fresh
npm ci                     # or the lockfile's package manager
cp .env.example .env.local # with dummy or test values
npm run build
```

- **The build fails from a fresh clone** (a missing file, a package only installed locally, a step only you know): **major**. Fix it, or document the step.
- **README covers:** what the app is, how to run it locally, how it's deployed, where the data lives, and the env vars. Missing run or deploy steps: **minor** each.
- **Node version pinned** (`engines` in `package.json`, or `.nvmrc`) and a lockfile committed (`sec-dependencies`).
- **Test data:** a seed script or fixtures, so a new developer doesn't need a copy of production. Copying production data to laptops is a privacy problem (`sec-privacy`).

## 5. Who owns it

Mark these `manual` and ask the owner:

- **Business tools in personal accounts.** Check the repo, the host project, the database, the domain and the API keys (analytics connectors, model providers). If the person leaves, the business can lose the app. **Major** for anything the business relies on. Move them to an organisation account, or add a second owner.
- **Only one person has admin** on each service. **Minor.** Add a second, with MFA (`sec-auth`).
- **Billing on a personal card,** or a card about to expire. **Minor.**
- **API keys created under one person's login** for a shared service: note who to ask to rotate or replace them.

## 6. Plans and renewals that can quietly stop it

- **Supabase free projects pause** after 7 days of low activity, though the data is kept ([Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)). Anything people rely on, running on a free project: **major**. Upgrade, or accept it in writing.
- **Free hosting limits:** bandwidth, function time and cron frequency on the host's free tier. Check the app's actual use against them.
- **Domains:** auto-renew on, a contact email someone reads, registrar lock and MFA (`sec-deploy`, section 7).
- **Keys and tokens that expire:** GitHub tokens, OAuth client secrets and connector API keys. Note their expiry dates somewhere the team will see them.

## 7. Handover notes

- **One page someone else could run it from.** Put it in the README, or link it from the README:
  - what the app does
  - where the code, data and config live
  - how to deploy and roll back
  - what to do when the usual things break (a failed cron, an expired key, a full database)
  - who to ask

  Missing: **minor**.
- **Decisions and gotchas** that only live in chat history or a builder's head: suggest a short `docs/decisions.md` or a CLAUDE.md for whoever works on it next with Claude.

## Checklist for the report card

Operations has no OWASP category of its own. Leave `owasp` empty on the report card, except configuration drift (A02) and unverifiable deployments (A08).

| Check | If it fails | OWASP |
| --- | --- | --- |
| Repo has a remote, and the deployed branch is on it | Major | A08 |
| No unpushed commits or local-only branches with real work | Major | |
| Production can be rebuilt from the remote alone | Major | A08 |
| No business data that exists only in this folder | Major | |
| No absolute local paths in production code | Major | |
| Nothing persistent written to disk on serverless hosts | Blocker | |
| Shared data not kept only in browser storage | Major | |
| Database schema, policies and functions all in migrations | Major | A02 |
| Every env var listed in `.env.example` | Minor | A02 |
| Dashboard-only settings documented | Minor | A02 |
| Fresh clone installs and builds | Major | |
| README covers run, deploy, data and env vars | Minor | |
| Business tools owned by an organisation, or with a second owner (owner confirms) | Major | |
| Nothing people rely on runs on a plan that pauses (owner confirms) | Major | |
| Domain auto-renews, expiring keys tracked (owner confirms) | Minor | |
| Handover page exists | Minor | |

---

## Review output format

```
## Operations review: <project>

### Only on this machine
- 3 local branches with no remote (feature/export-dst, last commit 12 Nov; ...)
- files.zip (14 MB, untracked) in the project root: what is it?
- 2 commits on test/ux-polish not on origin

### Only in a dashboard
- Live schema has table `month_closes` policies not in sql/ (owner to confirm via supabase db diff)

### Fresh clone
- npm ci and npm run build pass with .env.example values

### Found
- [Major] Repo, Vercel project and Supabase project are in a personal account for a company tool
- [Minor] README has no "settings that live in dashboards" section

### Fixed
- README: added env vars table and dashboard settings list

### Needs the owner
- Push or delete the 3 local branches; decide what files.zip is
- Move the repo and projects to the company organisation, or add a second owner
```
