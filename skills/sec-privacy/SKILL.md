---
name: sec-privacy
description: Check and fix privacy and data protection in websites and apps built with Claude, for UK GDPR, PECR and the Data (Use and Access) Act 2025, with EU GDPR notes. Covers cookie and tracking consent (including the 2026 exemptions for analytics), collecting only what's needed, retention and deletion, personal data in logs, analytics, error trackers and AI prompts, privacy notices that match what the code does, processors and international transfers, user rights (access, deletion, export), and encryption. Use when an app collects personal data or uses analytics, when asked about GDPR, cookies, consent or privacy, before launch in the UK or EU, or as part of sec-review.
---

# Privacy

Security keeps data from people who shouldn't have it. Privacy asks whether you should have it at all, for how long, and whether you told people. The law here is the UK GDPR, the Data Protection Act 2018 and PECR (for cookies and marketing), as amended by the Data (Use and Access) Act 2025. Article 32 of the UK GDPR also makes security itself a legal duty ([UK GDPR Art. 32](https://www.legislation.gov.uk/eur/2016/679/article/32)).

This skill checks what the code does against what the law expects and what the privacy notice says. It isn't legal advice. Where a finding depends on a judgement (lawful basis, whether a cookie is "strictly necessary", retention periods), say so and leave the decision to the owner.

Facts below were checked against legislation.gov.uk and ICO guidance in December 2026.

## How to use this skill

1. **Map the personal data.** Go through the database schema, forms, uploads, logs, analytics and third-party calls. For each item of personal data, record:
   - what it is
   - why it's collected
   - where it's stored
   - who else receives it (Supabase, Vercel, Stripe, email provider, analytics, model provider, error tracker)
   - how long it's kept
   - how it's deleted
2. **List every cookie and similar technology** (localStorage, pixels, fingerprinting scripts). Load the site in a fresh browser profile and record what's set **before any click** on a banner.
3. **Read the privacy notice and cookie notice**, if they exist, and compare them with the map.
4. Fix what's in code, list the rest for the owner, and report.

---

## 1. Cookies and consent (PECR)

- **Storing or reading anything on a device needs consent** unless an exception applies. That covers cookies, localStorage and pixels. The ICO's current guidance is [Guidance on the use of storage and access technologies](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/) (final, April 2026).
- **Strictly necessary** storage needs no consent: login sessions, a shopping basket, load balancing, security, and remembering the consent choice itself.
- **New exceptions since 5 February 2026** ([DUAA s.112 and Sch. 12](https://www.legislation.gov.uk/ukpga/2025/18/schedule/12), commenced by [SI 2026/82](https://www.legislation.gov.uk/uksi/2026/82/regulation/2/made)) cover:
  - **Statistics:** used only to collect usage statistics to improve your own site or service.
  - **Appearance and function:** remembering a user's display choices or adapting the site to their preferences.

  Both come with conditions: clear and comprehensive information, and a simple, free way to object. First-party, privacy-focused analytics can now often run without a consent banner if the owner gives that information and an opt-out. Ad pixels, cross-site tracking and analytics shared with a third party for its own purposes still need consent.
- **No non-essential tracking before consent.** Google Analytics, Meta Pixel, LinkedIn Insight, Hotjar or TikTok loading before the visitor chooses: **major**. Google Consent Mode with defaults set to `denied` is the standard pattern when Google tags are used.
- **The banner:** "Reject" as easy as "Accept", on the first layer; no pre-ticked boxes; consent is as easy to withdraw as to give (a link in the footer). "By using this site you agree" isn't consent.
- **EU visitors:** the EU ePrivacy rules haven't adopted the UK's new exceptions. Sites aimed at EU users still need consent for analytics in most member states.

## 2. Collect less

- **Every form field earns its place.** Date of birth, gender, full address and phone number "for later" are findings. **Minor** each, **major** for special category data (health, ethnicity, religion, sexuality, biometrics) or criminal records collected without a clear need and the extra conditions the law requires.
- **Uploaded files** carry data people don't realise: photo GPS metadata, document author names. Strip metadata on upload (`sec-input`, section 7).
- **Children's data:** if under-13s could use it, the ICO Children's Code applies. Flag it to the owner.

## 3. Keep it only as long as needed

- **Every table with personal data has a retention period** the owner has decided, and something that enforces it: a scheduled job (Supabase `pg_cron`, Vercel cron) that deletes or anonymises old rows. No fixed periods are set in law; the owner must set and justify them ([ICO storage limitation](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/data-protection-principles/a-guide-to-the-data-protection-principles/storage-limitation/)). No retention at all on personal data: **minor**. Indefinite retention of sensitive data, CVs or ID documents: **major**.
- **Deleting an account deletes the data:** database rows, storage files, and records in third-party tools where possible. Soft-delete flags that keep everything forever don't count.
- **Backups** follow the retention period too, on a rolling basis.

## 4. Personal data where it doesn't belong

- **Logs:** no passwords, tokens, full card numbers, or full request bodies with personal data. Mask emails and IPs where you can, and set log retention (Vercel and Supabase log retention, log drains). Request logging that records every body: **major**.
- **Analytics and session recording:** no emails, names or ids in URLs, page titles or custom events. Session-replay tools mask inputs by default; check it hasn't been switched off. PII sent to analytics: **major**.
- **Error trackers** (Sentry and similar): scrub request bodies and headers, and set `sendDefaultPii: false`.
- **URLs:** no personal data or tokens in query strings, which end up in logs, history and `Referer` headers.
- **AI prompts:** see `sec-ai`, section 5.
- **Emails to staff** containing full applicant or customer records: link to the record behind login instead.

## 5. Processors and transfers

- **List every third party that receives personal data:** hosting, database, email, payments, analytics, AI, error tracking and support chat. Each one needs a data processing agreement. Most providers include one in their terms; the owner should know where it is. Mark `manual`.
- **International transfers:** data in US regions needs a transfer mechanism (the UK-US data bridge for certified companies, or the IDTA or Addendum). Check where the Supabase project and Vercel functions run. Supabase regions are chosen per project, and a London region exists for UK-first apps.
- **AI providers:** check data retention and whether customer data is used for training.

## 6. The privacy notice matches reality

- **A privacy notice exists and is linked** from the footer and from every form that collects data. Missing on a site that collects personal data: **major**.
- **It names what is actually collected**, why, the lawful basis, who receives it, how long it's kept, international transfers, people's rights, and how to complain to the ICO. Compare it with the map from step 1. Every mismatch is a finding: **minor**, or **major** if it hides a whole category (such as a tracking pixel or an AI provider).
- **Contact for privacy requests** that someone actually reads.

## 7. People's rights

- **Access and export:** the owner can produce everything held about a person within a month. A simple admin export per user makes this possible.
- **Deletion:** see section 3. Account deletion in the app for self-serve products.
- **Correction:** users can edit their own details.
- **Marketing:** separate opt-in, never pre-ticked, with unsubscribe in every email (PECR).

## 8. Security as a privacy duty

- **Encryption in transit** (HTTPS, `sec-deploy`) and **at rest.** Supabase and the major hosts encrypt at rest by default. Consider column-level encryption for very sensitive fields.
- **Breaches:** a personal data breach likely to risk people must be reported to the ICO within 72 hours of becoming aware of it, where feasible, and people told without undue delay if the risk is high ([ICO personal data breaches](https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/)). The plan for that is in `sec-resilience`.
- **ICO data protection fee:** most organisations processing personal data must pay it. Mark `manual`.

## Checklist for the report card

Privacy has no OWASP Top 10 category of its own. On the report card leave `owasp` empty for these, except data minimisation (A06) and logging (A09).

| Check | If it fails | OWASP |
| --- | --- | --- |
| No non-essential storage or tracking before consent | Major | |
| Analytics without consent uses the DUAA statistics exception properly (info and opt-out) | Minor | |
| Consent banner: equal reject, no pre-ticks, easy withdrawal | Minor | |
| Only necessary fields collected | Minor (major for special category) | A06 |
| Retention periods set and enforced | Minor (major for sensitive data) | |
| Account deletion removes data and files | Major | |
| No passwords, tokens or full bodies in logs | Major | A09 |
| No personal data in analytics, URLs or error trackers | Major | |
| Processors listed with DPAs (owner confirms) | Minor | |
| International transfers covered (owner confirms) | Minor | |
| Privacy notice exists, linked, matches the code | Major | |
| User data can be exported and corrected | Minor | |
| Marketing consent separate and opt-in | Major | |
| ICO fee paid (owner confirms) | Minor | |

---

## Review output format

```
## Privacy review: <project>

### Data map
| Data | Why | Where | Shared with | Kept | Deleted by |
| --- | --- | --- | --- | --- | --- |
| Email, name | account | Supabase (eu-west-2) | Resend | while active | account deletion |
| CV file | application | Storage: cvs (private) | | forever ← | nothing ← |

### Cookies before consent
- _ga, _gid (Google Analytics) ← set before any choice
- sb-access-token (strictly necessary)

### Found
- [Major] GA loads in index.html:14 before consent
- [Major] CVs never deleted

### Fixed
- GA loads only after consent; Consent Mode defaults denied
- cron job deletes CVs 6 months after the role closes (migrations/0015_retention.sql); owner to confirm the period

### Needs the owner
- Privacy notice doesn't mention Resend or OpenAI; add them, plus the retention periods above
```
