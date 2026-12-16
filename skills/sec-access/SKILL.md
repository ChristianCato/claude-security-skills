---
name: sec-access
description: Check and fix authorisation in apps built with Claude: whether each user can reach only their own data and only the actions their role allows. Covers IDOR (changing an id in a URL or request to see someone else's record), ownership checks in every query, admin and role checks done on the server, features hidden in the UI but still open through the API, mass assignment, multi-tenant data separation, file and export links, and predictable ids. Proves fixes with two test accounts. Use when an app has more than one user, roles or teams, when asked about IDOR, permissions or access control, or as part of sec-review.
---

# Access control

Broken access control is number one in the OWASP Top 10:2025 ([A01](https://top10.owasp.org/2025/A01_2025-Broken_Access_Control/)), and it's the classic vibe-coded bug. An AI writes `GET /api/invoices/:id` that loads the invoice by id and returns it. It works perfectly in the demo, with one user. With two users, user B changes the number in the URL and reads user A's invoice.

Facts below were checked against OWASP documentation in December 2026.

## How to use this skill

1. **Write the access map** if `sec-database` hasn't already: each kind of record, who owns it (a user, a team, the public), and each role's rights (member, admin, staff). Ask the owner if it isn't obvious from the product.
2. **List every entry point that touches data:** API routes, Route Handlers, Server Actions, Edge Functions, RPC functions, direct Supabase or Firebase calls from the browser, file download URLs, exports, webhooks, and cron jobs that act on behalf of users.
3. **For each one, answer three questions:** Who is calling? (`sec-auth`) Does this record belong to them, or are they allowed to act on it? Is that checked on the server, in the query itself?
4. Fix, then **prove it with two test accounts** using `sec-probe idor`, and report.

---

## 1. Check ownership in the query, every time

- **Load by id and owner together,** so a record the caller doesn't own simply isn't found:
  ```ts
  const invoice = await db.invoice.findFirst({ where: { id, userId: user.id } });
  if (!invoice) return new Response('Not found', { status: 404 });
  ```
  Loading by id alone and returning it is a **blocker** for private data.
- **Return 404, not 403,** for records the caller doesn't own, so ids can't be probed for existence.
- **Updates and deletes too:** `update … where id = $1 and user_id = $2`. A read check followed by an update by id alone is a gap in the time between the two.
- **With Supabase from the browser, RLS is the ownership check** (`sec-database`). Server code using the service key skips RLS, so it needs explicit ownership checks just like an ORM would.
- **Nested resources:** `/api/projects/:projectId/tasks/:taskId` must check that the task belongs to that project *and* that the caller can access the project.

## 2. Roles are checked on the server

- **Hiding a button isn't access control.** If the UI hides "Delete user" from non-admins but `/api/admin/delete-user` doesn't check the role, anyone can call it. **Blocker.**
- **The role comes from somewhere the user can't edit:** a server-managed table, Supabase `app_metadata`, or custom claims set by the server. A role read from `localStorage`, a cookie the client sets, a request field or Supabase `user_metadata` is a **blocker**.
- **Check permissions, not just "is admin".** A helper such as `can(user, 'invoice:delete', invoice)` in one place beats `if (user.role === 'admin')` scattered across forty files ([OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)).
- **Deny by default.** New routes should fail closed until someone adds the rule.
- **Admin pages** live behind both the role check on every API route they call and a separate route prefix that's easy to audit.

## 3. Mass assignment

- **Never pass the whole request body into a create or update.** `db.user.update({ where: { id }, data: req.body })` lets a user send `{ "role": "admin", "credits": 99999, "user_id": "someone-else" }`. **Blocker** if a privileged field is reachable, **major** otherwise.
- **Sign-up is a create too.** A sign-up form that saves whatever fields arrive lets anyone register with `"role": "admin"` or `"is_admin": true`. New accounts always get the default role from the server. With Supabase, anything passed in `signUp({ options: { data } })` lands in `user_metadata`, which the user can change at any time, so a role read from there is a **blocker** (see section 2).
- **Pick fields explicitly,** or parse with a schema that only lists the editable ones (`zod` `.pick()` or `.strict()`) ([OWASP Mass Assignment Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html)).
- Supabase updates from the browser can set any column the RLS policy and column grants allow. See `sec-database`, section 2.

## 4. Teams and tenants

- **Every query in a multi-tenant app filters by tenant,** taken from the server-verified membership, never from a request field such as `orgId` without checking the caller belongs to it.
- **Invites:** an invite link or code can only be used once, expires, and adds the user to the inviting org only. A user can't raise their own role in a team.
- **Leaving or being removed** from a team revokes access immediately, including through cached data and signed URLs.

## 5. Files, exports and links

- **Download links for private files** are signed and short-lived, or go through an API route that checks ownership. A permanent public URL to a CV or an invoice is a **blocker**.
- **Exports and reports** (CSV, PDF) apply the same filters as the screen. "Export all" is a classic leak.
- **Share links** are long random tokens, can be revoked, and expire if the content is sensitive.
- **Predictable ids** (`/invoice/1041`) make IDOR trivial to find, but they don't cause it. Switching to UUIDs makes guessing harder and is worth doing; the ownership check is still the fix.

## 6. Other entry points people forget

- **Supabase RPC functions** (`/rest/v1/rpc/…`) and Edge Functions: check the user inside each one.
- **GraphQL resolvers:** check ownership in each resolver, not only at the top-level query.
- **Webhooks and cron jobs** acting for a user take the user from trusted data (a Stripe customer id mapped server-side), never from a field an outsider can set.
- **WebSocket and Realtime channels:** Supabase Realtime respects RLS for Postgres Changes. Broadcast and Presence on private channels need Realtime authorisation policies.
- **Search and autocomplete endpoints** often skip the filters the main list applies.

## 7. Proving it

Every route that takes an id gets the two-account test:

```bash
node probe.mjs idor --url http://localhost:3000 --path "/api/invoices/{id}" --id <A's invoice> --token-a <A> --token-b <B>
```

Do it for read, update and delete routes, file links and exports. Then repeat as a member against admin routes. List any route you couldn't test as `manual` rather than calling it a pass.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| Every record lookup filters by owner or tenant | Blocker | A01 |
| Updates and deletes filter by owner | Blocker | A01 |
| Admin and staff routes check the role on the server | Blocker | A01 |
| Roles come from server-controlled data | Blocker | A01 |
| No request body passed straight into create/update | Blocker or major | A01 |
| Tenant id taken from verified membership | Blocker | A01 |
| Private files served by signed short-lived URLs or checked routes | Blocker | A01 |
| Exports apply the same filters as the screen | Major | A01 |
| RPC functions, Edge Functions and Server Actions check the user | Blocker | A01 |
| Not-owned records return 404 | Polish | A01 |
| Deny by default for new routes | Minor | A06 |
| User B can't read, change or delete user A's records (probed) | Blocker | A01 |
| Member can't call admin routes (probed) | Blocker | A01 |

---

## Review output format

```
## Access review: <project>

### Routes checked (12)
| Route | Owner check | Role check | Probed |
| --- | --- | --- | --- |
| GET /api/invoices/:id | added | n/a | B refused (404) |
| POST /api/admin/users | n/a | added | member refused (403) |

### Found
- [Blocker] api/invoices/[id].ts:9 loads by id only
- [Blocker] api/profile.ts:14 updates with req.body; role and credits writable

### Fixed
- Ownership in the query for 5 routes; profile update limited to name and avatar_url with zod .strict()

### Manual
- Realtime broadcast channel "team-chat": no test accounts in a second team yet
```
