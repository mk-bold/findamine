import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
  CURRENT_CONSENT_NOTICE_VERSION,
  childPhotoSharingEnabled,
  evaluateChildPermission,
  stripServerOnlyConsentKeys,
  type ParentalConsentRecordLike,
} from "@/lib/consent/child-permissions";
import { verifyKwsSignature } from "@/lib/consent/kws-signature";

const good: ParentalConsentRecordLike = {
  consent_type: "parental",
  granted: true,
  verified_at: "2026-12-01T00:00:00Z",
  revoked_at: null,
  metadata: { method: "kws", scopes: ["photo_upload"], notice_version: CURRENT_CONSENT_NOTICE_VERSION },
};
const decide = (records: ParentalConsentRecordLike[], featureEnabled = true, role = "child") =>
  evaluateChildPermission({ role, permission: "photo_upload", featureEnabled, records });

describe("evaluateChildPermission", () => {
  it("leaves non-child accounts unaffected", () => {
    expect(decide([], false, "adult")).toEqual({ allowed: true, reason: "not_a_child" });
  });

  it.each([null, undefined, "", "unknown"])("denies an unrecognized role: %s", (role) => {
    expect(evaluateChildPermission({ role, permission: "photo_upload", featureEnabled: true, records: [good] }))
      .toEqual({ allowed: false, reason: "unknown_role" });
  });

  it("denies every child while the feature is off, even with valid consent", () => {
    expect(decide([good], false)).toEqual({ allowed: false, reason: "feature_disabled" });
  });

  it("allows only a verified, scoped, current KWS consent", () => {
    expect(decide([good])).toEqual({ allowed: true, reason: "verified_consent" });
  });

  it.each([
    ["no records", [], "no_consent"],
    ["revoked", [{ ...good, revoked_at: "2026-12-02T00:00:00Z" }], "consent_revoked"],
    ["pending verification", [{ ...good, verified_at: null }], "consent_unverified"],
    ["declined", [{ ...good, granted: false }], "consent_unverified"],
    ["email-link only", [{ ...good, metadata: { ...(good.metadata as object), method: "email_link" } }], "method_insufficient"],
    ["no method", [{ ...good, metadata: { scopes: ["photo_upload"], notice_version: CURRENT_CONSENT_NOTICE_VERSION } }], "method_insufficient"],
    ["older notice", [{ ...good, metadata: { ...(good.metadata as object), notice_version: "2020-old" } }], "notice_outdated"],
    ["other scope only", [{ ...good, metadata: { ...(good.metadata as object), scopes: ["chat"] } }], "scope_missing"],
    ["non-parental type", [{ ...good, consent_type: "research" }], "no_consent"],
    ["malformed metadata", [{ ...good, metadata: "nope" }], "method_insufficient"],
  ] as const)("denies when %s", (_label, records, reason) => {
    expect(decide([...records])).toEqual({ allowed: false, reason });
  });

  it("reports revocation first when several records fail", () => {
    expect(decide([{ ...good, verified_at: null }, { ...good, revoked_at: "x" }]).reason).toBe("consent_revoked");
  });

  it("denies a grant alongside a revocation regardless of record order", () => {
    const revoked = { ...good, revoked_at: "2026-12-02T00:00:00Z" };
    expect(decide([revoked, good])).toEqual({ allowed: false, reason: "consent_revoked" });
    expect(decide([good, revoked])).toEqual({ allowed: false, reason: "consent_revoked" });
  });
});

describe("childPhotoSharingEnabled", () => {
  it("is on only for the exact string true", () => {
    expect(childPhotoSharingEnabled({})).toBe(false);
    expect(childPhotoSharingEnabled({ CHILD_PHOTO_SHARING_ENABLED: "1" })).toBe(false);
    expect(childPhotoSharingEnabled({ CHILD_PHOTO_SHARING_ENABLED: "TRUE" })).toBe(false);
    expect(childPhotoSharingEnabled({ CHILD_PHOTO_SHARING_ENABLED: "true" })).toBe(true);
  });
});

describe("stripServerOnlyConsentKeys", () => {
  it("removes method, scopes, notice version and provider fields from client metadata", () => {
    expect(
      stripServerOnlyConsentKeys({ method: "kws", scopes: ["photo_upload"], notice_version: "v", provider: "kws", provider_ref: "r", note: "ok" })
    ).toEqual({ note: "ok" });
  });
});

describe("verifyKwsSignature", () => {
  const secret = "whsec_test";
  const body = '{"name":"consent:changed"}';
  const now = 1_765_000_000_000;
  const sign = (t: number, s = secret, b = body) => createHmac("sha256", s).update(`${t}.${b}`).digest("hex");

  it("accepts a valid signature inside the window", () => {
    expect(verifyKwsSignature({ rawBody: body, header: `t=${now},v1=${sign(now)}`, secrets: [secret], nowMs: now + 1000 })).toEqual({ ok: true, timestampMs: now });
  });

  it("accepts any matching v1 during secret rotation", () => {
    const header = `t=${now},v1=${sign(now, "old")},v1=${sign(now, "new")}`;
    expect(verifyKwsSignature({ rawBody: body, header, secrets: ["new"], nowMs: now }).ok).toBe(true);
  });

  it.each([
    ["missing header", null, "missing"],
    ["no timestamp", `v1=${"a".repeat(64)}`, "malformed"],
    ["no signature", `t=${now}`, "malformed"],
    ["wrong secret", `t=${now},v1=${sign(now, "other")}`, "mismatch"],
    ["stale timestamp", `t=${now - 10 * 60 * 1000},v1=${sign(now - 10 * 60 * 1000)}`, "stale"],
  ] as const)("rejects %s", (_l, header, reason) => {
    expect(verifyKwsSignature({ rawBody: body, header, secrets: [secret], nowMs: now })).toEqual({ ok: false, reason });
  });

  it("rejects a modified body", () => {
    expect(verifyKwsSignature({ rawBody: body + " ", header: `t=${now},v1=${sign(now)}`, secrets: [secret], nowMs: now }).ok).toBe(false);
  });

  it("refuses to verify without a configured secret", () => {
    expect(verifyKwsSignature({ rawBody: body, header: `t=${now},v1=${sign(now)}`, secrets: [""], nowMs: now })).toEqual({ ok: false, reason: "no_secret" });
  });
});
