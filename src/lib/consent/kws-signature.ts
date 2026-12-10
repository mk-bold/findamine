import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifies a Kids Web Services webhook `x-kws-signature` header:
 *   t=<unix ms>,v1=<hex hmac>[,v1=<hex hmac>...]
 * where each v1 is HMAC-SHA256(secret, `${t}.${rawBody}`). Several v1 values
 * appear during secret rotation; any match against any active secret passes.
 *
 * The raw body must be the exact bytes received (verify before JSON.parse).
 * Requests outside the tolerance window are rejected to limit replay; callers
 * must also de-duplicate by event so a replay inside the window is a no-op.
 *
 * Header format checked against Epic's public KWS webhook docs on 2026-12-05;
 * confirm against the sandbox before enabling.
 */
export const KWS_SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000;

export type KwsSignatureResult =
  | { ok: true; timestampMs: number }
  | { ok: false; reason: "missing" | "malformed" | "stale" | "mismatch" | "no_secret" };

export function verifyKwsSignature(input: {
  rawBody: string;
  header: string | null | undefined;
  secrets: string[];
  nowMs?: number;
  toleranceMs?: number;
}): KwsSignatureResult {
  const secrets = input.secrets.filter((s) => s.length > 0);
  if (secrets.length === 0) return { ok: false, reason: "no_secret" };
  if (!input.header) return { ok: false, reason: "missing" };

  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of input.header.split(",")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1" && /^[0-9a-f]{64}$/i.test(value)) signatures.push(value.toLowerCase());
  }
  if (!timestamp || !/^\d{10,16}$/.test(timestamp) || signatures.length === 0) {
    return { ok: false, reason: "malformed" };
  }
  const timestampMs = Number(timestamp);
  const now = input.nowMs ?? Date.now();
  if (Math.abs(now - timestampMs) > (input.toleranceMs ?? KWS_SIGNATURE_TOLERANCE_MS)) {
    return { ok: false, reason: "stale" };
  }

  const signed = `${timestamp}.${input.rawBody}`;
  for (const secret of secrets) {
    const expected = Buffer.from(createHmac("sha256", secret).update(signed).digest("hex"), "utf8");
    for (const sig of signatures) {
      const got = Buffer.from(sig, "utf8");
      if (got.length === expected.length && timingSafeEqual(got, expected)) return { ok: true, timestampMs };
    }
  }
  return { ok: false, reason: "mismatch" };
}

/** Secrets from KWS_WEBHOOK_SECRETS (comma-separated, for rotation). */
export function kwsWebhookSecrets(env: Record<string, string | undefined> = process.env): string[] {
  return (env.KWS_WEBHOOK_SECRETS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}
