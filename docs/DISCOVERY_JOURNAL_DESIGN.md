# Discovery journal: implementation brief

Status (2026-12-08): first release built on branch `feat/responsive-journal`,
off by default, not deployed, migration not applied. No AI assistance. The
gameplay release hold remains in effect.

## What is built

- Storage: `supabase/migrations/097_discovery_journal.sql`. Owner-only table,
  no PostgREST privileges for `anon` or `authenticated`, RLS on with no
  policies. Verified on a throwaway local Postgres by
  `scripts/verify-journal-migration.sh` (12 checks, including both orderings
  of a save racing an account deletion).
- Deletion: a trigger on `users.deleted_at` deletes the owner's notes inside
  the `delete_user_account` transaction, so children deleted with a parent are
  covered. A second trigger refuses a write for a deleted account and holds a
  share lock on the users row, so an in-flight save cannot re-create a note.
- API: `GET/POST /api/v1/journal`, `PATCH/DELETE /api/v1/journal/:id`,
  `GET /api/v1/journal/export`. Every query filters by the caller's users.id;
  another person's note and a missing note both return 404. Edits carry a
  version and return 409 with the current note on a conflict. 60 writes per
  hour and 500 notes per person. Responses are `private, no-store`. Database
  errors never reach the client.
- Eligibility: `mayKeepJournal` allows teen and adult roles; child accounts and
  missing or unknown roles are refused by the page and the API.
- Page: `/journal` (404 while the flag is off). Optional fixed question,
  character count, explicit "Saved." only after the server confirms, failed
  saves keep the text, two-step delete, and a download button. Nothing is kept
  on the device.
- Entry point: a Journal row in the Profile tab's "Your pages" list, shown only
  while the flag is on and the account may keep a journal. The Profile tab
  stays lit on `/journal`. The layout passes the flag to the browser through
  `ClientFlagsProvider` (`src/lib/features/client-flags.tsx`); it hides the
  link only, and the page and API still check the flag themselves.
- Browser check on the local test stack (2026-12-08): write, save, export,
  edit, reload, delete, and a child account refused by the page, the link
  and the API. 17 of 17 checks passed.
- Flag: `FINDAMINE_JOURNAL_ENABLED=1` on the deployment turns it on.

## Before turning the flag on

1. Mark approves the retention line in `docs/SECURITY_PROGRAM.md` and the
   privacy notice adds the journal (what is stored, who can read it, how to
   delete and download it).
2. Apply migration 097 to the live database (snapshot first), then run the
   deletion check against a test account.
3. Check the page by hand on a phone and with a screen reader, then link it
   from navigation for a small pilot.

The original brief follows.

**AIEM dependency:** This artifact implements the AIEM Canonical Package (kept privately in the project owner's "8-AI Canon" folder), version 3.0.0 (2026-10-06). If this artifact conflicts with that package on theory, learning architecture, access, identity, retention, research alignment, evidence governance, or live-activity design, the canonical package controls.

## Purpose and first release

Give a player a private place to record an observation, a question, and what
they would like to investigate next. Writing is optional, and the player's own
words remain the source of truth. A short, optional reflection prompt can help
the player think without generating the answer for them. The first release
should have no AI call, no public gallery, no scoring, no social sharing, and
no assumption that journal entries are research data.

The journal is not an AIEM Assessment or evidence that a person has learned or
developed a disposition. If AI assistance is added, the player chooses whether
to request it and whether to adopt a suggestion. Preserve the original entry;
do not silently replace a player's words. Any future transcript, suggestion, or
accepted-edit retention must be disclosed and designed separately.

## Privacy and authorization contract

- An entry belongs to one authenticated player. The owner alone can create,
  read, edit and delete it in the first release; instructors, guardians, other
  players, and administrators do not receive a journal reader by default.
  Access required for support or legal obligations needs a separate, explicit
  policy and implementation.
- Server routes must authenticate active users and enforce ownership on every
  operation, including update and delete. Service-role database access bypasses
  row-level security, so a UI-only owner check is insufficient. Use database
  policies as an additional layer, and test cross-account identifiers directly.
- Treat missing or unrecognized roles as ineligible for AI transmission. The
  current `child-ai-policy.ts` says a child account's own words must never be
  sent to an AI model. Apply that restriction server-side to all journal AI
  routes; do not rely on a hidden button. A static reflection prompt is not an
  AI call. Any change to child-data handling needs consent design and review.
- Before storage is enabled, specify storage location, retention, export,
  account deletion and backup treatment. Do not promise deletion from backups
  or device caches until verified. Incorporate the journal in the existing
  account-deletion workflow and privacy notice before launch.
- A draft must not be placed in shared analytics, research exports, logs,
  notification text, a public URL, or an AI prompt without the necessary
  explicit authorization and an implemented policy. Avoid logging entry text.
- If the network fails, leave the editor open with the unsaved text and a
  retry option; do not report it as saved. Offline persistence and multi-device
  sync require an explicit design, including shared-device risks and conflict
  handling. Do not call device storage private without explaining its limits.

## Proposed data and interaction

Use the smallest useful record: owner identifier, entry identifier, player
text, optional hunt/stop reference validated against the user's access,
creation and update times, and a version for conflict detection. Keep any
prompt selection or AI-generated suggestion separate from player text. A
bounded text length, per-user write limits, and a clear error state protect the
service without truncating silently.

The first interaction: open Journal, write an observation, optionally answer a
reflection prompt, save, reopen and edit. Show when the save succeeds. Provide
an explicit delete control and confirmation. The owner can use it without
completing a hunt; the journal must not change scoring, hunt timing, route
progress, or research assignment.

## Implementation and verification sequence

1. Trace the existing deletion and data-export paths and document the exact
   retention behavior. Design a local migration and its rollback and verify it
   against a disposable database; do not apply it to the shared database.
2. Implement owner-scoped API operations with conflict handling and tests for
   cross-user access, missing and blocked accounts, malformed input, save
   failure, retries, and deletion. Test both the service-role route and direct
   client database access.
3. Implement the editor and list behind a disabled release flag. Test keyboard,
   long text, small screens, screen readers, offline errors, and account
   switching. Never seed real children's data into test fixtures.
4. Review the notice against actual data flows and obtain legal review for
   child use. Verify deletion/export and migration deployment before inviting
   a small pilot. Review the pilot's effect on the existing game before release.
5. Only after the first release is verified, design optional AI help and
   organizer-selectable rules. Test both the allowed and unavailable paths and
   prevent bypasses. Keep assistance visible and user-controlled; a prompt
   alone cannot establish independent authorship.

## Open dependencies

- Account deletion currently scrubs `public.users` and keeps its row, so an
  `ON DELETE CASCADE` on the journal owner is insufficient. The deletion
  transaction must remove journal rows for each scrubbed account, including
  children deleted with a parent. A journal write already in flight must not
  re-create an entry after that scrub. Test both orderings against a disposable
  database before enabling storage. Backup retention remains unverified.
- `/api/v1/gdpr` records export requests; the route does not itself produce an
  export. Identify and verify the actual fulfillment process and include the
  owner's journal before promising export coverage. Research dataset exports
  are a separate flow and must not pick up journal text by default.

- Epic has been contacted about User Permissions test access; provider event
  formats, permission changes, revocation and authentication remain unverified.
- A proposed retention period and deletion/backup behavior need evidence from
  the actual hosting configuration and review before a notice can promise them.
- Determine whether organizer rules ever make journal entries required. If so,
  distinguish instructional requirements from research enrollment and provide
  an accessible, non-AI alternative before enabling the rule.
