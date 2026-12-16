---
name: sec-input
description: Check and fix how apps built with Claude handle untrusted input. Covers validation with a schema at every trust boundary, SQL and NoSQL injection, cross-site scripting (innerHTML, dangerouslySetInnerHTML, v-html, markdown rendering, javascript: links), open redirects, server-side request forgery when the server fetches a URL, command injection, path traversal, and file uploads (type, size, storage, filenames, serving). Use when an app has forms, API routes, rich text, uploads or URL inputs, when asked about XSS, injection or validation, or as part of sec-review.
---

# Input and uploads

Everything that arrives from outside is untrusted: form fields, query strings, headers, cookies, JSON bodies, webhook payloads, uploaded files, and text from an AI model. The rule is short: validate it on the way in, and encode it for wherever it's going on the way out. AI-written code usually does neither, because the happy path works without them.

Facts below were checked against OWASP documentation in December 2026. Prompt injection has its own skill, `sec-ai`.

## How to use this skill

1. **List the entry points** from the `sec-review` map: every route and Server Action, every form, every upload, every place the server fetches a URL, every webhook.
2. **Search for the dangerous sinks:**
   ```
   dangerouslySetInnerHTML  innerHTML  outerHTML  insertAdjacentHTML  document.write  v-html  {@html
   eval(  new Function(  setTimeout("  marked(  markdown-it  showdown
   $queryRawUnsafe  $executeRawUnsafe  sql.raw(  .raw(  query(`  + req.  ${req.
   exec(  execSync(  spawn(  child_process
   fs.readFile(  path.join(  res.sendFile(
   fetch(req.  fetch(body.  axios.get(url
   redirect(  res.redirect(  location.href =  window.location =
   ```
3. Check each sink against the rules below, fix it, and report.

---

## 1. Validate at the boundary

- **Parse every request body, query and param with a schema** (zod, valibot, yup) on the server before using it. Check types, lengths, formats and allowed values, and reject anything else ([OWASP Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)). An API route that uses raw `req.body` fields is **minor** on its own, and becomes part of the larger finding when it feeds a sink below.
- **Client-side validation is for the user's convenience only.** Anyone can skip it with curl.
- **Allow-lists beat block-lists:** `z.enum(['asc','desc'])`, not "strip semicolons".
- **Limit sizes:** body size, string lengths and array lengths, so one request can't exhaust memory (see `sec-abuse`).

## 2. SQL and NoSQL injection

- **Parameterised queries only.** The Supabase client, Prisma, Drizzle and Knex query builders parameterise for you. The risk is the raw escape hatches: `$queryRawUnsafe`, `sql.raw()`, string-built SQL in `pg` or `mysql2`, and Postgres functions that use `execute format('… %s …', input)` instead of `%L` or `%I` ([OWASP SQL Injection Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)). User input concatenated into SQL is a **blocker**.
- **Dynamic column or table names** (sort by, filter by) come from an allow-list, never straight from input.
- **Supabase filters built from strings:** `.or(\`name.ilike.%${q}%\`)` lets a user inject extra PostgREST filter conditions. Escape or validate `q`, or use separate `.ilike()` calls. **Major.**
- **MongoDB:** reject objects where a string is expected, otherwise `{"$ne": null}` in a login field logs anyone in.

## 3. Cross-site scripting (XSS)

React, Vue and Svelte escape text by default. XSS comes through the escape hatches ([OWASP XSS Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)).

- **Stored XSS usually comes through a field nobody thinks of as content:** a username, display name, team name or bio that other people see in a list, a comment thread, an admin panel or an email. Set a test account's name to `<img src=x onerror=alert(1)>` on the local app and open every page that shows names, including the admin pages. Text rendered by React, Vue or Svelte shows the tag harmlessly; an escape hatch runs it.
- **`dangerouslySetInnerHTML`, `innerHTML`, `v-html` and `{@html}` with anything a user or a model wrote** is a **blocker** if other users see it, and **major** if only the author does. Render as text, or sanitise with [DOMPurify](https://github.com/cure53/DOMPurify) first.
- **Markdown:** most renderers pass raw HTML through unless told not to. Disable HTML (`markdown-it` with `html: false`), or sanitise the output. `react-markdown` is safe by default as long as `rehype-raw` isn't added without `rehype-sanitize`.
- **Links from users:** `href={user.website}` allows `javascript:alert(1)`. Allow only `http:` and `https:` (and `mailto:` where needed).
- **Inline `<script>` holding JSON state** needs `<` escaped, or a `</script>` in the data breaks out.
- **DOM sinks in vanilla JS:** `element.innerHTML = location.hash…`, `document.write`, and `eval` on anything from the URL.
- **SVG uploads** can carry script. See section 7.
- A **CSP** (see `sec-headers`) limits the damage if one gets through. It's a second line, not the fix.

## 4. Open redirects

- **`?next=`, `?redirect=` and `?returnTo=` parameters** must be relative paths on your own site. Check that the value starts with `/` and not `//` or `/\`, or match it against an allow-list ([OWASP Unvalidated Redirects Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html)). An open redirect after login is **major**, because it makes convincing phishing links and can leak tokens.

## 5. Server-side request forgery (SSRF)

When the server fetches a URL the user supplied (link previews, "import from URL", webhooks the user configures, image proxies, AI tools that browse):

- **Allow `https:` only,** resolve the host, and **refuse private, loopback and link-local addresses** (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` including the cloud metadata address `169.254.169.254`, `::1`, `fc00::/7`). Check again after redirects, or turn redirects off ([OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)). An unrestricted fetch of a user URL is **major**.
- **Use an allow-list of domains** when the feature only needs a few.
- Set a timeout and a maximum response size.

## 6. Command injection and path traversal

- **Never build shell commands from input.** Use `execFile` or `spawn` with an argument array, never `exec` with a string. **Blocker.**
- **File paths from input:** resolve them and check the result stays inside the intended folder (`path.resolve(base, name).startsWith(base + path.sep)`), or map ids to paths on the server. `../../.env` must fail.

## 7. File uploads

([OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html))

- **Allow-list the types** the feature needs. Check the extension *and* the file's content (magic bytes) on the server; the browser's `Content-Type` is just a claim.
- **Size limits** on the server and on the storage bucket (Supabase: bucket `file_size_limit` and `allowed_mime_types`).
- **Rename files** to a random id. Never use the uploaded filename as a storage path.
- **Store outside the web root,** or in object storage, and serve with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff` for anything that isn't a plain image.
- **SVG and HTML uploads** can run script when opened on your domain. Refuse them, sanitise them, or serve them from a separate domain. **Major** if accepted from users and served inline.
- **Private files** go in private buckets (`sec-database`, section 4) with per-user paths.
- **Images:** re-encoding them (for example with `sharp`) strips metadata such as GPS location, which is also a privacy win (`sec-privacy`).
- **Zip files and documents** processed on the server need limits on decompressed size and file count.
- **Virus scanning** is worth adding when files are passed on to other people (CVs to recruiters, documents to staff).

## 8. Errors

- **Don't echo input back in errors** without encoding it.
- **Don't send stack traces or SQL errors to the browser** (`sec-deploy`). Catch, log the detail on the server, and return a plain message. OWASP 2025 has a category for this: [A10 Mishandling of Exceptional Conditions](https://top10.owasp.org/2025/).
- **Fail closed:** if validation throws, the request is refused, not let through.

## Checklist for the report card

| Check | If it fails | OWASP |
| --- | --- | --- |
| Request bodies and params validated with a schema on the server | Minor | A05 |
| No user input concatenated into SQL or PostgREST filters | Blocker | A05 |
| Sort and filter columns from an allow-list | Major | A05 |
| No unsanitised HTML from users or models rendered | Blocker | A05 |
| Markdown rendered with raw HTML off or sanitised | Major | A05 |
| User-supplied links limited to http/https | Major | A05 |
| Redirect parameters limited to same-site paths | Major | A01 |
| Server-side fetches of user URLs block private addresses | Major | A01 |
| No shell commands built from input | Blocker | A05 |
| File paths from input can't escape their folder | Blocker | A01 |
| Uploads allow-listed by type and content, size-limited | Major | A06 |
| Uploaded files renamed and served safely | Major | A06 |
| SVG/HTML uploads refused, sanitised or served from another domain | Major | A05 |
| Errors don't echo input or show stack traces | Minor | A10 |

---

## Review output format

```
## Input review: <project>

### Found
- [Blocker] components/Comment.tsx:22 renders comment.body with dangerouslySetInnerHTML; other users see it
- [Major] api/search.ts:7 builds .or(`title.ilike.%${q}%`) from the query string
- [Major] Uploads accept any type; avatars bucket has no size limit

### Fixed
- Comment body rendered as text; markdown via react-markdown without rehype-raw
- Search uses .ilike('title', `%${escape(q)}%`)
- Upload route checks magic bytes for png/jpeg/webp, 5 MB limit; bucket limits set in migrations/0014.sql

### Proved
- Posted <img src=x onerror=alert(1)> as a comment on localhost: rendered as text
```
