/**
 * Parental-consent permissions for child accounts.
 *
 * One place decides whether a child account may do something that needs a
 * parent's verifiable permission (today: upload a photo that leaves the
 * device). Every answer defaults to NO.
 *
 * A child permission is granted only when ALL of these hold:
 *  1. The feature is switched on for the deployment (CHILD_PHOTO_SHARING_ENABLED).
 *  2. There is a parental consent record for this child that is granted,
 *     verified and not revoked.
 *  3. It was obtained through a verifiable method that is strong enough for
 *     disclosure (Kids Web Services consent management). The existing email
 *     link only activates the account; it does not authorize sharing photos.
 *  4. It names this specific permission in its scopes.
 *  5. It was given against the current consent notice version, so changing
 *     what we collect or share forces fresh consent.
 *
 * Non-child accounts are unaffected. Pure and deterministic for unit tests;
 * the DB loader lives in child-permissions-server.ts.
 */

export const CHILD_PERMISSIONS = ["photo_upload"] as const;
export type ChildPermission = (typeof CHILD_PERMISSIONS)[number];

/**
 * Bump when the parental notice changes what is collected, how it is used, or
 * who it is shared with. Existing consents then stop authorizing anything.
 */
export const CURRENT_CONSENT_NOTICE_VERSION = "2026-12-draft-1";

/** Consent methods strong enough to authorize disclosure of a child's photos. */
export const DISCLOSURE_METHODS = ["kws"] as const;

// Explicit roles prevent a missing or unrecognized role from bypassing the
// child permission gate. New roles need an intentional decision here.
const NON_CHILD_ROLES = ["teen", "adult", "parent", "teacher", "hunt_creator", "admin", "researcher"] as const;

export interface ParentalConsentRecordLike {
  consent_type: string;
  granted: boolean | null;
  verified_at: string | null;
  revoked_at: string | null;
  metadata?: unknown;
}

export interface ParsedConsentScope {
  method: string | null;
  scopes: string[];
  noticeVersion: string | null;
}

/** Reads the method, scopes and notice version stored in consent_records.metadata. */
export function parseConsentScope(metadata: unknown): ParsedConsentScope {
  const m = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : {};
  const scopes = Array.isArray(m.scopes) ? m.scopes.filter((s): s is string => typeof s === "string") : [];
  return {
    method: typeof m.method === "string" ? m.method : null,
    scopes,
    noticeVersion: typeof m.notice_version === "string" ? m.notice_version : null,
  };
}

export type PermissionDecision =
  | { allowed: true; reason: "not_a_child" | "verified_consent" }
  | {
      allowed: false;
      reason:
        | "feature_disabled"
        | "unknown_role"
        | "no_consent"
        | "consent_unverified"
        | "consent_revoked"
        | "method_insufficient"
        | "scope_missing"
        | "notice_outdated";
    };

const FAILURE_ORDER = [
  "consent_revoked",
  "consent_unverified",
  "method_insufficient",
  "notice_outdated",
  "scope_missing",
] as const;

export function evaluateChildPermission(input: {
  role: string | null | undefined;
  permission: ChildPermission;
  featureEnabled: boolean;
  records: ParentalConsentRecordLike[];
  noticeVersion?: string;
}): PermissionDecision {
  if (input.role !== "child") {
    return input.role && (NON_CHILD_ROLES as readonly string[]).includes(input.role)
      ? { allowed: true, reason: "not_a_child" }
      : { allowed: false, reason: "unknown_role" };
  }
  if (!input.featureEnabled) return { allowed: false, reason: "feature_disabled" };

  const parental = input.records.filter((r) => r.consent_type === "parental");
  if (parental.length === 0) return { allowed: false, reason: "no_consent" };
  // Until provider events establish an authoritative, ordered permission state,
  // an older grant must not override a revocation in another record. This is
  // deliberately conservative: renewed consent needs reconciliation first.
  if (parental.some((r) => r.revoked_at)) return { allowed: false, reason: "consent_revoked" };

  const notice = input.noticeVersion ?? CURRENT_CONSENT_NOTICE_VERSION;
  const failures = new Set<(typeof FAILURE_ORDER)[number]>();
  for (const r of parental) {
    if (!r.granted || !r.verified_at) {
      failures.add("consent_unverified");
      continue;
    }
    const scope = parseConsentScope(r.metadata);
    if (!scope.method || !(DISCLOSURE_METHODS as readonly string[]).includes(scope.method)) {
      failures.add("method_insufficient");
      continue;
    }
    if (scope.noticeVersion !== notice) {
      failures.add("notice_outdated");
      continue;
    }
    if (!scope.scopes.includes(input.permission)) {
      failures.add("scope_missing");
      continue;
    }
    return { allowed: true, reason: "verified_consent" };
  }
  // Report the most actionable reason (revocation outranks everything).
  const reason = FAILURE_ORDER.find((f) => failures.has(f)) ?? "no_consent";
  return { allowed: false, reason };
}

/** Deployment switch; anything other than the exact string "true" is off. */
export function childPhotoSharingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CHILD_PHOTO_SHARING_ENABLED === "true";
}

/** Metadata keys only the server's verified consent flow may write. */
export const SERVER_ONLY_CONSENT_KEYS = ["method", "scopes", "notice_version", "provider", "provider_ref"] as const;

export function stripServerOnlyConsentKeys(metadata: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (!(SERVER_ONLY_CONSENT_KEYS as readonly string[]).includes(k)) out[k] = v;
  }
  return out;
}
