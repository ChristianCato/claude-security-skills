---
name: sec-dependencies
description: Check and fix dependencies and supply chain risk in apps built with Claude. Covers npm audit and known CVEs (including the 2025 and 2026 Next.js and React Server Components advisories), lockfiles committed and used in CI, packages an AI made up or misspelled (slopsquatting and typosquatting), install scripts, abandoned or unnecessary packages, third-party scripts loaded from CDNs, GitHub Actions pinning and tokens, and keeping things updated with Dependabot or Renovate. Use when asked about dependencies, npm audit, CVEs or supply chain, before launch, or as part of sec-review.
---

# Dependencies

A typical vibe-coded app pulls in hundreds of packages nobody chose deliberately. Three things go wrong:

- **Known holes.** An old Next.js with a published remote code execution bug.
- **Packages that shouldn't exist.** Models invent plausible package names, and attackers register them. A 2025 study found at least 5.2% of packages suggested by commercial models, and 21.7% by open-source models, didn't exist ([Spracklen et al.](https://arxiv.org/abs/2406.10279)).
- **Poisoned updates.** The Shai-Hulud worm in September and November 2025 spread through npm install scripts, stole tokens and republished victims' own packages ([Unit 42](https://unit42.paloaltonetworks.com/npm-supply-chain-attack/)).

Facts below were checked against npm, GitHub, Next.js and React advisories in December 2026. Advisories move weekly; check the linked pages on the day you review.

## How to use this skill

1. **Run the audit** and keep the output:
   ```bash
   npm audit --omit=dev            # what ships
   npm audit                       # everything, including build tools
   npx npm-check-updates           # what's out of date (read-only)
   ```
   ([npm audit docs](https://docs.npmjs.com/cli/v11/commands/npm-audit)). Use `pnpm audit`, `yarn npm audit` or `bun audit` as the project dictates. Some framework advisories reach `npm audit` late or not at all, so also check the framework's own security page (section 2).
2. **Read `package.json` line by line.** For each dependency: does the code use it, is it the real package, and is it maintained?
3. Fix, run the build and tests, and report.

---

## 1. Known vulnerabilities

- **Critical or high advisories in production dependencies** that are reachable from the app: **major**, or **blocker** for remote code execution or auth bypass in the framework itself. In build-only tools: **minor**.
- **Fix with the smallest upgrade that clears it:** `npm audit fix` (never `--force` without reading what it changes), or bump the specific package. Run the build and tests after.
- **Can't upgrade?** Use `overrides` in `package.json` to pin a patched transitive version, and note why.
- **Don't chase every moderate advisory** in dev tooling. Say which you left and why.

## 2. Framework advisories to check by version

| Package | Issue | Safe from |
| --- | --- | --- |
| `next` | All 2025–2026 advisories, including Server Components RCE and image optimiser issues | 16.5.2 or 15.5.31 ([December 2026 release](https://nextjs.org/blog/december-2026-security-release), [all advisories](https://nextjs.org/blog/security)) |
| `next` | CVE-2025-29927 middleware bypass via `x-middleware-subrequest` | 15.2.3, 14.2.25, 13.5.9, 12.3.5 ([advisory](https://github.com/vercel/next.js/security/advisories/GHSA-f82v-jwr5-mffw)) |
| `react-server-dom-*` | CVE-2025-55182 "React2Shell" unauthenticated RCE in Server Components | 19.0.1, 19.1.2, 19.2.1 and later patches ([React blog](https://react.dev/blog/2025/12/03/critical-security-vulnerability-in-react-server-components)) |

- An App Router app on a vulnerable `next` that was online and unpatched when React2Shell was published (4 December 2025) should rotate its secrets, as Vercel advised ([Next.js CVE-2025-66478](https://nextjs.org/blog/CVE-2025-66478)). Tell the owner if the git history shows that.
- Next.js now says middleware (Proxy) isn't an authorisation boundary at all. See `sec-auth`.
- Also check the versions of Vite, SvelteKit, Nuxt, Astro, Express and the Supabase and Stripe SDKs against their GitHub security advisories.

## 3. Packages that shouldn't be there

- **Check every name against the registry:** `npm view <name> name repository.url time.created maintainers`. Warning signs:
  - created in the last few months
  - no repository link
  - one maintainer with no other packages
  - weekly downloads in the tens
  - a name one character off a popular package (`reacts-dom`, `expresss`, `supabase-js` without the `@supabase/` scope)
- **A package that doesn't match a real, established project** is a **blocker** until removed. Check its install scripts and source before anything else runs.
- **Unused dependencies** add risk for nothing: `npx depcheck`, then remove them. **Polish** each, **minor** if there are many.
- **Prefer the platform** (`fetch`, `crypto.randomUUID`, `Intl`, `structuredClone`) over tiny packages that wrap it.

## 4. Lockfiles and installs

- **Commit the lockfile** (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`). Missing: **major**, because every deploy can pull different code.
- **Use `npm ci`** (or the frozen-lockfile equivalent) in CI and on the host. Vercel and Netlify do this when a lockfile is present.
- **Install scripts:** know which packages run `preinstall` or `postinstall`. pnpm and Bun block install scripts by default unless allow-listed. With npm, consider `ignore-scripts=true` in `.npmrc` with an explicit allow-list, as the [OWASP NPM Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/NPM_Security_Cheat_Sheet.html) describes.
- **A cool-down period** before installing brand-new releases (several days) avoids most worm-style attacks, which are caught within hours. Renovate's `minimumReleaseAge` and pnpm's `minimumReleaseAge` do this.

## 5. Keeping current

- **Dependabot or Renovate** with security updates on, and grouped weekly updates for the rest. None: **minor**.
- **A Node.js version that's still supported**, pinned in `package.json` `engines` and on the host.

## 6. Third-party scripts in the page

- **Every `<script src="https://…">` from another domain runs with full access to the page:** sessions, forms and data ([OWASP Third Party JavaScript Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Third_Party_Javascript_Management_Cheat_Sheet.html)). List them all. Remove what isn't needed, and allow the rest explicitly in the CSP (`sec-headers`).
- **Pinned CDN files** (a fixed version, such as `cdn.jsdelivr.net/npm/x@1.2.3/…`) get an `integrity="sha384-…"` attribute and `crossorigin="anonymous"`. Unpinned `@latest` URLs from a CDN: **major**.
- **Prefer bundling** libraries over loading them from a CDN at runtime.
- **Analytics and chat widgets** are also a privacy question (`sec-privacy`).

## 7. CI and publishing

- **GitHub Actions:** pin third-party actions to a full commit SHA, not a tag. Set `permissions:` to the minimum (`contents: read` by default). Never print secrets. Don't run untrusted pull request code with secrets (`pull_request_target` with a checkout of the PR head is the classic mistake).
- **Tokens:** npm, GitHub and Vercel tokens in CI are scoped and expire. GitHub's 2025 npm changes push publishers towards trusted publishing and short-lived tokens ([GitHub blog](https://github.blog/security/supply-chain-security/our-plan-for-a-more-secure-npm-supply-chain/), [npm trusted publishing](https://docs.npmjs.com/trusted-publishers)).
- **If the project publishes packages,** use trusted publishing with provenance.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| No critical/high advisories in production dependencies | Major (blocker for framework RCE/auth bypass) | A03 |
| Framework on a version past all known critical advisories | Blocker | A03 |
| Every dependency is a real, established package | Blocker | A03 |
| No unused dependencies | Minor | A03 |
| Lockfile committed and used for installs | Major | A08 |
| Install scripts known and limited | Minor | A08 |
| Automated security updates on | Minor | A03 |
| Supported Node.js version pinned | Minor | A03 |
| Third-party scripts listed, needed and allowed in CSP | Minor | A08 |
| Pinned CDN scripts use SRI; no `@latest` URLs | Major | A08 |
| GitHub Actions pinned to SHAs with minimal permissions | Minor | A08 |
| CI tokens scoped and short-lived | Minor | A08 |

---

## Review output format

```
## Dependencies review: <project>

### Audit
- npm audit --omit=dev: 2 critical, 3 high → 0 critical, 0 high
- next 15.1.4 → 15.5.31

### Found
- [Blocker] next 15.1.4 is affected by CVE-2025-66478 (RCE) and CVE-2025-29927
- [Blocker] "supabase-auth-helpers-react" is not the official package (created 2026-09, no repo)
- [Major] No lockfile committed

### Fixed
- Upgraded next and react; removed the fake package and 6 unused ones; committed package-lock.json

### Needs the owner
- App was unpatched online during December 2025: rotate secrets (see sec-secrets list)
- Turn on Dependabot security updates
```
