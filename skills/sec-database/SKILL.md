---
name: sec-database
description: Check and fix database access rules in apps built with Claude, mainly Supabase row-level security (RLS) and Firebase Security Rules. Covers RLS switched on for every exposed table, policies that actually check the user, UPDATE policies with WITH CHECK, user_metadata in policies, views and security definer functions that bypass RLS, storage bucket policies, exposed schemas, the service key on the server only, and Firebase rules left in test mode. Writes migrations with the fixes and proves them with the public key. Use when an app uses Supabase, Firebase or another backend-as-a-service, when asked about RLS or database security, or as part of sec-review.
---

# Database rules

With Supabase or Firebase, the browser talks to the database directly. The public key in the bundle is meant to be public. The only thing stopping a visitor from reading every row is the database's own rules. When those rules are missing or wrong, anyone can open the browser console and download the lot. This is the single most common serious hole in vibe-coded apps.

Facts below were checked against Supabase and Firebase documentation in December 2026. Follow the source link before you build on a detail.

## How to use this skill

1. **Collect the schema.** Read `supabase/migrations/*.sql`, `supabase/schema.sql`, any `sql/` folder and `firestore.rules` and `storage.rules`. If the schema only exists in the dashboard and the Supabase MCP or CLI is available, ask the owner before reading it: `supabase db dump --schema public` or `list_tables`. If neither is available, ask the owner to export it.
2. **Run Supabase's own checks.** The Security Advisor in the dashboard (Database → Advisors) lints for RLS off, exposed views and risky functions ([Supabase database advisors](https://supabase.com/docs/guides/database/database-advisors)). With the Supabase MCP, `get_advisors` with type `security` returns the same list. Read it, and don't treat it as complete.
3. **List every table, view, function and bucket** the app can reach, and for each one write down who should be able to read it, insert into it, update it and delete from it. Do this from what the app does, before you read the policies. Then compare the two.
4. Fix with a new migration file, prove it with `sec-probe rls` and an IDOR check signed in as a second user, and report.

Don't apply migrations to a hosted project yourself unless the owner asks. Write the file and tell them how to apply it (`supabase db push`, or paste it into the SQL editor).

---

## 1. RLS on every table the API can see

- **Every table in an exposed schema (`public` by default) needs RLS turned on.** If it's off, the anon or publishable key can read, insert, update and delete every row ([Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)). RLS off on a table that holds user data is a **blocker**.
- **Policies don't remove grants.** Supabase grants the `anon` and `authenticated` roles access to new tables by default. For a server-only table, also `revoke all on <table> from anon, authenticated` so a future policy mistake can't open it.
- The Security Advisor flags this as `rls_disabled_in_public` (error), views that skip RLS as `security_definer_view` (error), and `using (true)` style policies as `permissive_rls_policy` (warning).
- **RLS on with no policies denies everything** to the anon and authenticated roles. That's safe, and it's the right default for tables only the server touches.
- Tables made in the dashboard's Table Editor get RLS on by default. Tables made in SQL migrations don't. Check every migration with `create table` for a matching `alter table … enable row level security`.
- **Turn off what isn't needed.** If the app never reads a schema from the browser, remove it from the exposed schemas (Project Settings → Data API). Server-only tables can live in a schema that isn't exposed.

## 2. Policies that actually check the user

A policy that exists isn't automatically a good one. Check each one against the access map from step 3.

- **`using (true)` for `select`** means anyone can read every row. That's fine only for content that's genuinely public, such as published posts. For anything else it's a **blocker**, however it's named.
- **Tie rows to the user** with `auth.uid()`, written as `(select auth.uid())` so Postgres evaluates it once per query rather than once per row ([Supabase RLS performance](https://supabase.com/docs/guides/database/postgres/row-level-security#rls-performance-recommendations)):
  ```sql
  create policy "Owners read their invoices" on invoices
    for select to authenticated
    using ((select auth.uid()) = user_id);
  ```
- **Name the role** with `to authenticated` (or `to anon`). A policy without `to` applies to every role, which is easy to get wrong.
- **`auth.uid() is not null` alone only checks that someone is logged in.** Any user can then read everyone's rows. That's a **blocker** for private data, and it's the most common broken policy.
- **UPDATE needs both `using` and `with check`.** `using` decides which rows a user can target, and `with check` decides what the row may look like afterwards. Without `with check`, a user can change `user_id` and hand a row to someone else, or move it into another team. This is **major**.
- **INSERT needs `with check`** that pins the owner column to the caller: `with check ((select auth.uid()) = user_id)`. Otherwise users can create rows as other people.
- **Don't trust `user_metadata` in policies.** Users can edit their own `raw_user_meta_data` from the browser, so a policy based on `auth.jwt() -> 'user_metadata' ->> 'role'` lets anyone make themselves admin. That's a **blocker**. Store roles in `app_metadata`, which only the server can set, or in a table the user can't write to ([Supabase: user metadata](https://supabase.com/docs/guides/auth/managing-user-data)).
- **Internal tools:** "any authenticated user" is only safe when nobody outside the team can get an account. Turn off public sign-up (`sec-auth`), and have the policies check that the user is on an allow-list table (`exists (select 1 from allowed_emails where email = auth.jwt() ->> 'email')`) or has a confirmed company email address. A domain check on an unconfirmed email lets anyone sign up as `anything@yourcompany.co.uk`.
- **Teams and organisations:** check membership through a join to a membership table, and make sure users can't insert themselves into a team in that table.
- **Columns:** RLS works on rows, not columns. If a user can read their own row but some columns on it must stay hidden (a `stripe_customer_id`, an `is_admin` flag, internal notes), move those columns to a separate table or revoke column privileges. Likewise, a user who can update their own row can update every column on it, including `is_admin` and `credits`. Restrict that with column-level `grant update (name, avatar_url)` or a trigger.

### Records that must never change

Some rows are a record: an issued quote, an archived version, an audit entry, a change log. If the app can overwrite them, so can anyone who can call the API with a valid session.

- **Don't upsert them.** An upsert (`Prefer: resolution=merge-duplicates` in PostgREST, `.upsert()` in supabase-js) quietly replaces an existing row with the same key. Write records with a plain insert, so a second write with the same key fails.
- **Give them no UPDATE or DELETE policy,** and add a trigger so even the server can't change them by mistake:
  ```sql
  create function public.records_are_final() returns trigger language plpgsql as $$
  begin raise exception 'record % is final', old.id; end $$;
  create trigger records_are_final before update or delete on public.issued_quotes
    for each row execute function public.records_are_final();
  ```
  Where records share a table with editable rows, check the key in the trigger (`if old.k like 'issued:%' then raise …`).
- Records that can be overwritten or deleted by the users who wrote them are **major**, and a **blocker** where they're the evidence for money or a contract.

## 3. Things that skip RLS

- **Views** run with the privileges of whoever created them unless they're made with `security_invoker = true` (Postgres 15+). A view over a protected table, created by `postgres`, exposes every row ([Supabase: securing views](https://supabase.com/docs/guides/database/postgres/row-level-security#views)). Add `with (security_invoker = true)`, or move the view out of the exposed schema. **Blocker** if it exposes private data.
- **`security definer` functions** run as their owner and skip RLS. If one sits in an exposed schema, anyone can call it through `/rest/v1/rpc/`. Either make it `security invoker`, move it to a schema that isn't exposed, or check `auth.uid()` inside it and `revoke execute … from anon, public`. Always `set search_path = ''` on `security definer` functions.
- **The service key** (`service_role`, or a `sb_secret_` key) bypasses RLS completely. It belongs only in server code (API routes, Edge Functions, cron jobs), never in the browser. See `sec-secrets`. In server code, use it only where bypassing RLS is the point. For requests made on behalf of a user, create the client with the user's token so RLS still applies.
- **Materialised views and foreign tables** don't support RLS. Keep them out of exposed schemas.

## 4. Storage buckets

- **Public buckets** serve every file to anyone with the URL, with no policy check. They're right for avatars and marketing images, but a **blocker** for CVs, ID documents, invoices or anything private ([Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)).
- **Private buckets** need policies on `storage.objects`. The usual pattern puts each user's files in a folder named after their id:
  ```sql
  create policy "Users read own files" on storage.objects for select to authenticated
    using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
  ```
  Write matching `insert`, `update` and `delete` policies.
- **Signed URLs** for private files should expire quickly: minutes, not weeks.
- File type and size limits belong on the bucket and in `sec-input`.

## 5. Supabase project settings worth checking

These live in the dashboard, so mark them `manual` on the report card unless the owner confirms them.

- **Email confirmation** is on, or sign-ups are otherwise controlled (see `sec-auth`).
- **Production checklist.** Supabase publishes one; walk through its security items with the owner ([Supabase production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)).
- **Network restrictions and SSL enforcement** if the database is reached directly from servers.
- **Point-in-time recovery or backups** for production data (see `sec-resilience`).

## 6. Firebase

- **Security Rules left in test mode** (`allow read, write: if request.time < timestamp.date(…)`) or `allow read, write: if true` mean the database is open. **Blocker** ([Firebase Security Rules](https://firebase.google.com/docs/rules)).
- **`if request.auth != null`** only checks that someone is signed in, the same mistake as section 2. Compare `request.auth.uid` with the document's owner field.
- **Validate writes in the rules:** field types, which fields may change, and that the owner field can't change.
- **Storage rules** follow the same rules as the database.
- **App Check** cuts down abuse from scripts calling your Firebase backend directly. It complements Security Rules and doesn't replace them ([Firebase App Check](https://firebase.google.com/docs/app-check)).

## 7. Other backends

For Prisma, Drizzle or raw SQL behind your own API, the database rules are your API code. Check ownership in every query (`where: { id, userId: session.user.id }`) in `sec-access`. If the database is reachable from the internet with a password, it needs a strong unique password, SSL, and network restrictions where the host offers them.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| RLS enabled on every table in exposed schemas | Blocker | A01 |
| No `using (true)` on private tables | Blocker | A01 |
| Policies compare `auth.uid()` with the owner, not just "logged in" | Blocker | A01 |
| UPDATE policies have `with check` | Major | A01 |
| Internal-tool policies check an allow-list or confirmed company email, not just "logged in" | Blocker | A01 |
| Records that must not change are insert-only, with no update/delete policy and a guard trigger | Major | A08 |
| INSERT policies pin the owner column | Major | A01 |
| No policy trusts `user_metadata` | Blocker | A01 |
| Users can't update privileged columns (`role`, `is_admin`, `credits`) | Blocker | A01 |
| Views over private tables use `security_invoker` or aren't exposed | Blocker | A01 |
| `security definer` functions not callable by anon, `search_path` set | Major | A01 |
| Private files in private buckets with per-user policies | Blocker | A01 |
| Service key used only on the server | Blocker | A04 |
| Unused schemas not exposed | Minor | A02 |
| Security Advisor clean (owner confirms) | Varies | A02 |
| Anon key reads nothing private (probed) | Blocker | A01 |
| User B can't read user A's rows (probed) | Blocker | A01 |
| Firebase rules not in test mode, compare `request.auth.uid` | Blocker | A01 |

---

## Review output format

```
## Database review: <project>

### Access map
| Table | Read | Insert | Update | Delete | Policies before → after |
| --- | --- | --- | --- | --- | --- |
| invoices | owner | owner | owner (not user_id) | none | RLS off → 3 policies |

### Found
- [Blocker] invoices: RLS off (migrations/0003_invoices.sql:1). Anon key returned rows in sec-probe
- [Blocker] profiles: update policy has no with check; users can set is_admin (migrations/0005.sql:22)

### Fixed
- supabase/migrations/0012_rls.sql: RLS on 4 tables, 11 policies, column grant on profiles

### Needs the owner
- Apply 0012_rls.sql: `supabase db push`, then re-run `node probe.mjs rls ...`
- Security Advisor still lists 1 warning: leaked password protection is off (Auth settings)

### Proved
- rls: 0 of 9 tables readable with the publishable key (was 4)
- idor: user B got 0 rows for user A's invoice id
```
