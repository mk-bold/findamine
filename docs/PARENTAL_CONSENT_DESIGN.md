# Parental consent and child permissions

Status: groundwork, not enabled. Prepared 2026-12-05. Nothing in this change
alters what a child account can do today: child photos stay on the device.

## What exists today

- `register-child` creates a child account in `pending_consent` and a
  `consent_records` row (`consent_type = 'parental'`, `child_id`, one-time
  `verification_token`). The parent's email link (`/api/v1/consent/coppa/verify`)
  sets `granted` and `verified_at` and activates the account.
- Child photos are never uploaded: four hard-coded `role === "child"` checks in
  `play/_lib/photos.ts`, `play/[huntId]/capture`, `play/[huntId]/arrive-photo`,
  and a second lock in `safety/photo-moderation.ts`.

The email link proves that someone clicked a link and currently activates the
account. Whether that process meets applicable requirements for the account's
actual data practices requires legal review; it does not authorize photo sharing.

## What this change adds

| Piece | File | Purpose |
|---|---|---|
| Permission rules | `src/lib/consent/child-permissions.ts` | One decision for each child permission; defaults to deny |
| DB loader | `src/lib/consent/child-permissions-server.ts` | Reads the child's parental consent records; any error denies |
| KWS webhook signature check | `src/lib/consent/kws-signature.ts` | HMAC-SHA256 over `t.rawBody`, rotation-aware, 5-minute window, timing-safe |
| Client metadata hardening | `src/app/api/v1/consent/route.ts` | Clients can no longer write `method`, `scopes`, `notice_version`, `provider`, `provider_ref` on a parental consent |
| Tests | `src/__tests__/child-permissions.test.ts` | 26 cases: every denial reason, rotation, replay window, tampering |

A child permission (only `photo_upload` so far) is granted only when the
deployment switch `CHILD_PHOTO_SHARING_ENABLED=true` is set **and** a parental
record for that child is granted, verified, not revoked, obtained through
Kids Web Services consent management (`method: "kws"`), names the permission in
`scopes`, and matches `CURRENT_CONSENT_NOTICE_VERSION`. Changing the notice
version invalidates every earlier consent. Any parental record with a revocation
denies access even alongside a grant. This conservative rule can also block a
later renewed consent until the provider's authoritative event ordering and
reconciliation are designed and verified.

Epic's Parent Verification verifies adult status; it does not collect consent
or satisfy direct notice by itself. User Permissions access has been requested;
its actual webhook authentication, event ordering and test behavior must be
confirmed before the signature helper is used for that service. Reference:
https://dev.epicgames.com/docs/kids-web-services/parent-verification-service/pv-service-flow

The gate also denies missing or unknown user roles. The local migration
`076_harden_rls.sql` removes direct client insert and update policies on
`consent_records`. A read-only inspection of the connected Supabase project
named `findamine` on 2026-12-07 found RLS enabled and one SELECT policy, with
no INSERT or UPDATE policies. This does not establish that the live app uses
that project; table-level INSERT and UPDATE grants also exist. Confirm the
actual live database and test direct client attempts to forge a grant before
connecting the gate or enabling sharing.

Consent details are stored in `consent_records.metadata` (`method`, `scopes`,
`notice_version`, `provider_ref`), so no migration is needed yet.

## Not yet built (needs the KWS sandbox)

1. **KWS consent flow start:** create the KWS user/consent request for the child
   with granular purposes, passing our consent record id as the opaque
   external payload.
2. **Webhook route** (`/api/v1/consent/kws/webhook`): verify the signature with
   `verifyKwsSignature` on the raw body, de-duplicate by event id (a replay inside
   the window must be a no-op), map consent/permission events onto the child's
   record, and record revocations. The event names and payload fields must be
   confirmed against the sandbox; the public docs show an envelope with `name`,
   `time`, `payload.userId`, `payload.externalPayload`, `payload.settings`.
3. **Wiring:** replace the four `role === "child"` photo checks with
   `decideChildPermission(supabase, user, "photo_upload")`, keeping the
   photo-moderation child lock until child-specific moderation, display rules
   (who can see a child's photo) and removal are designed and tested.
4. **Parent controls:** view and revoke each permission; revocation deletes or
   hides already-shared photos; audit entries for grant, change and revocation.
5. **Notice:** the parental notice text, versioned as
   `CURRENT_CONSENT_NOTICE_VERSION`, reviewed against actual collection,
   processors, retention and deletion.

## Owner actions (Mark)

- Epic developer account and KWS product setup; sandbox credentials and webhook
  secret (to be stored as `KWS_WEBHOOK_SECRETS`, comma-separated for rotation).
- Confirm KWS terms, pricing and supported regions; legal review of the
  parental notice and of sharing children's photos at all.
- Apple Developer Program enrollment for the iOS app (needs Mark's Apple ID with
  two-factor authentication, legal name and payment; enrolling as an
  organization also needs a D-U-N-S number). An agent cannot create this.

## Release boundary

Held for after the current game ends (Friday at midnight; confirm date and time
zone). With the switch off, behaviour is unchanged.
