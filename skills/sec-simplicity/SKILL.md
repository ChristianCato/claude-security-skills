---
name: sec-simplicity
description: Check that the code of a site or app built with Claude is simple enough for a developer to read and check, and cut the bloat. Covers dead code and old copies, unused dependencies, logic copied in several places (especially auth and permission checks), files and functions too big to follow, abstractions with one user, AI leftovers in comments and debug code, and lint and type settings that hide problems. Use when someone who isn't a developer wants their code to be reviewable by one, when a codebase feels bloated or hard to follow, before handing a project to a developer, or as part of sec-review.
---

# Simple to check

Most of us building with Claude aren't developers. At some point a developer will look at the code: to review it, to take it over, or to work out what went wrong. If they can't follow it, they can't check it, and anything they can't check might be hiding a hole. Bloat is a security problem in its own right, too:
- A permission check copied into twelve routes is twelve chances for one copy to be different. One usually is.
- Dead code still gets deployed. An old `/api/admin-old` route nobody remembers is still reachable.
- Every unused package is code from a stranger that runs in your build and might get a bad update.

AI-written code bloats in the same few ways every time: a second version of a file instead of an edit, a helper written again because the first one wasn't noticed, a wrapper around a wrapper, comments that narrate the chat ("Updated to fix the bug"), and `console.log` left everywhere. This skill finds those, removes what's safe, and leaves the code shorter and plainer without changing what it does.

## How to use this skill

1. **Get a baseline.** Run the tests if there are any, and build the app. Note which pages and routes work. Every change below must leave these the same.
2. **Measure.** For JavaScript and TypeScript:
   - `npx knip` lists unused files, exports and dependencies ([knip](https://knip.dev)).
   - `npx jscpd src --min-lines 8` finds copied blocks ([jscpd](https://github.com/kucherenko/jscpd)).
   - List the biggest files: `git ls-files '*.ts' '*.tsx' '*.js' '*.jsx' | xargs wc -l | sort -n | tail -20`.
   - `npx eslint .` and `npx tsc --noEmit` if they're set up.
   For Python, `vulture` finds dead code and `ruff` covers lint.
3. **Read the security paths by hand:** where the app decides who the user is, where it decides what they may see, and where data comes in. These should each live in one obvious place.
4. **Fix in small steps,** checking the build and tests after each one. Commit or keep a diff per step so any step can be undone.
5. Report in the format at the end, with the before and after counts.

## What counts as a safe fix

Do without asking:
- Delete code nothing uses, once you've checked it isn't loaded by name (see the trap below).
- Remove unused dependencies, commented-out blocks, debug logging and chat-narration comments.
- Replace copies of the same logic with one shared function, when the copies really are the same.

Ask first:
- Deleting whole files, routes or database functions.
- Splitting a big file, or any change that moves a lot of code around.
- Anything where two "copies" differ. The difference might be a bug or might be on purpose; ask which.

**The trap: code loaded by name.** Frameworks find some code by its file name or a string, so a search shows no callers: Next.js `app/` and `pages/` routes, Vercel `api/` functions, Supabase edge functions and SQL functions called with `rpc('name')`, cron entries in `vercel.json`, webhooks registered in a dashboard. Check these before calling anything dead, and if a route is truly unused, remove it on purpose and say so, because removing it changes what the deployed app answers to.

---

## 1. Dead code and old copies

- Files with `old`, `copy`, `v2`, `backup`, `new` or a date in the name, next to the one in use.
- Components, pages, helpers and exports nothing imports (`knip`).
- Routes and API endpoints nobody calls. If one is still deployed, it's still reachable: that's a finding even if the page links to it nowhere.
- Commented-out blocks. Git keeps the history; the file doesn't need to.
- Test pages, seed data and sample JSON that ship in the production build.
- Feature flags that are always on or always off.

## 2. Dependencies

- Packages in `package.json` that nothing imports.
- Two packages doing the same job (two date libraries, two HTTP clients, `lodash` and `underscore`).
- A package for something the platform already does: `axios` where `fetch` works, `moment` for one date format, `uuid` where `crypto.randomUUID()` works, a UI kit pulled in for one button.
- Each one removed is one less thing for `sec-dependencies` to watch.

## 3. Logic in more than one place

The copies that matter most are security logic. Each should exist once, on the server, and be easy to find:
- Getting the signed-in user (one helper, used by every protected route).
- Checking the user may see or change a record.
- Validating input (one schema per shape, shared by the form and the API).
- Creating the Supabase or database client (one server client, one browser client).

Then the rest: the same calculation, formatting or fetch in several components. Compare copies line by line before merging them; if they differ, that's either a bug in one of them or a reason they're separate. Ask.

## 4. Size and shape

Rough limits; a developer will tolerate more, but past these it's usually doing several jobs:
- A file over about 400 lines, or a React component over about 250.
- A function over about 60 lines, or nested more than three levels deep.
- One file that fetches data, holds state, calculates and renders.

Split by what each part does, and name the parts after that. Don't split for the sake of a line count.

## 5. More structure than the job needs

- An abstraction with one user: a factory that makes one thing, an interface with one implementation, a generic hook used once.
- Config for values that never change.
- Wrappers around a library that add nothing but a name.
- Clever one-liners that need a comment to explain them. Plain code that needs no comment is better.

## 6. Names, comments and leftovers

- Names say what a thing is or does: `getInvoicesForUser`, not `handleData2`.
- Comments explain why, not what. Remove comments that narrate the conversation ("Here we now...", "Fixed as requested", "Updated version") and ones that repeat the code.
- `console.log` debugging, especially anything that logs request bodies, tokens or personal data (see `sec-privacy`).
- `TODO`s with no owner. Either do it, turn it into an issue, or delete it.
- Env vars in `.env.example` that nothing reads.

## 7. The guard rails

These make the next round of bloat show up on its own:
- TypeScript `strict` on, or at least no `any` in the auth, access and payment code.
- No `// @ts-ignore` or `eslint-disable` on security paths without a comment saying why.
- ESLint running in CI with `no-unused-vars` and unused-import rules.
- A README that says how to run it, where the auth and access checks live, and what each top-level folder is for. That one paragraph saves a reviewer an hour.

---

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| Getting the user and checking access each live in one place, on the server | Major | A06 |
| No copies of a security check that differ from each other | Major | A01 |
| No unused routes or API endpoints still deployed | Major | A02 |
| No unused dependencies | Minor | A03 |
| No old copies of files, commented-out blocks or test pages in the build | Minor | A02 |
| No logic copied in three or more places | Minor | A06 |
| No file over about 400 lines doing several jobs | Minor | A06 |
| No debug logging of request bodies, tokens or personal data | Major | A09 |
| No chat-narration comments or ownerless TODOs | Polish | A06 |
| Lint and type checks run, with no unexplained ignores on security paths | Minor | A06 |
| README says how to run it and where the security checks live | Polish | A06 |

---

## Review output format

```
## Simplicity review: <project>

### Before → after
| Measure | Before | After |
| --- | --- | --- |
| Lines of code (src) | 14,210 | 11,380 |
| Unused files (knip) | 23 | 0 |
| Unused dependencies | 9 | 0 |
| Copied blocks (jscpd) | 31 | 6 |
| Files over 400 lines | 7 | 2 |

### Found
- [Major] The "is this the owner?" check is copied in 11 API routes; api/export.ts compares the wrong field
- [Major] api/admin-old.ts is unused but still deployed
- [Minor] dayjs, moment and date-fns all installed; only dayjs used

### Fixed
- lib/auth.ts: one requireOwner() used by all 11 routes (api/export.ts now checks user_id)
- Removed 23 unused files and 9 dependencies; build and tests unchanged

### Needs the owner
- Delete api/admin-old.ts? Nothing calls it, but it is live at /api/admin-old
- Dashboard.tsx (1,240 lines): split into data, chart and table parts?
```
