# Findamine Written Information Security Program

- **Operator:** Agentic Learning LLC (a Utah limited liability company)
- **Effective Date:** 2026-12-04
- **Designated Security Coordinator:** Mark Keith (`support@findamine.app`, `292 W Isabel Ln, Provo, UT 84604`, `801-674-5159`)

This document establishes the written information security program and data-retention schedule for Findamine (`https://findamine.app`), maintained in accordance with the FTC Children's Online Privacy Protection Rule (16 C.F.R. Part 312, as amended 2025).

## 1. Scope and Risk Assessment

Findamine collects only the minimum personal information necessary to operate location-based educational hunts, protect players, and run the optional adult-only IRB research study.

Key risks and mitigations:
1. **Children's data (under 13):** Prevented from uploading photos, voice recordings, or precise GPS arrival coordinates. Parent/teacher verifiable email consent is required before activating a child account.
2. **Unauthorized database access:** Mitigated via PostgreSQL Row-Level Security (RLS) on every public table, separate service-role API routes with explicit session/role verification, and revocation of direct client writes on safety/legal tables.
3. **Media exposure and hidden EXIF GPS:** Mitigated by stripping EXIF/GPS metadata on upload (`sharp` re-encoding), storing personal captures/avatars/audio in private buckets served via short-lived signed URLs, and moderating non-child image uploads via OpenAI `omni-moderation-latest`.
4. **Abuse, scraping, and credential stuffing:** Mitigated via Upstash Redis rate limiting, hashed-IP tracking for anonymous abuse prevention, strict CSP/HSTS security headers, and CSRF origin checks.

## 2. Administrative Safeguards

- **Designated Coordinator:** One named coordinator oversees access, secret rotation, vendor review, and incident response.
- **Least Privilege & Secret Hygiene:** Production credentials (`SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `CRON_SECRET`) are stored as encrypted/secret Vercel environment variables, never committed to source control, and rotated if personnel or vendors change.
- **Vendor Diligence:** Third-party processors (Supabase, Vercel, Upstash, Resend, Google Maps, OpenRouter/Anthropic, OpenAI) are used only as needed to provide the service and under terms prohibiting independent commercial reuse or training on user data.
- **Annual Review:** The security coordinator reviews access permissions, third-party processors, dependency advisories, and this program at least once every 12 months and after any material architecture change.

## 3. Technical Safeguards

- **Encryption in Transit & At Rest:** All web and mobile traffic uses TLS (`Strict-Transport-Security` enforced). Database storage and object buckets are encrypted at rest by Supabase. Passwords are salted and hashed by Supabase Auth and never readable by application code.
- **Data Minimization:** Child accounts (`role = 'child'`) never store `arrival_lat`/`arrival_lng`, never upload photos (`local_only: true`), and never upload audio recordings.
- **Deletion & Retention Automation:**
  - Account deletion (`delete_user_account`, migration `071`) immediately erases profile identity, play sessions, messages, photos, and personal records while keeping de-identified safety/consent audit trails.
  - Arrival coordinates and uploaded stop photos/audio are deleted **12 months** after a hunt (`src/lib/safety/data-retention.ts`), except de-identified research data retained under IRB protocol.
  - Discovery journal notes (`journal_entries`, migration `097`, not yet live): kept until the owner deletes a note or their account. Account deletion removes every note in the same transaction (database trigger), and a save in progress cannot re-create one. Child accounts cannot keep a journal. Owners download their notes from `/api/v1/journal/export`. This line takes effect only when the journal is released (`FINDAMINE_JOURNAL_ENABLED=1`); the retention period is a proposal awaiting approval.
  - Safety complaint logs, moderation reports, and property-owner removal requests are retained permanently as a safety and compliance record (personal contact details of a property owner may be redacted upon verified request after resolution).

## 4. Incident and Breach Response

1. **Containment:** Revoke compromised credentials/sessions, disable affected endpoints or holds, and preserve forensic logs.
2. **Assessment:** Determine scope, affected accounts (especially any child accounts), and exposed data elements within 24 hours.
3. **Notification:** Notify affected parents/users and applicable regulators under Utah data-breach law and COPPA rules without unreasonable delay.
4. **Remediation:** Patch root cause, rotate all affected secrets, and update this program.
