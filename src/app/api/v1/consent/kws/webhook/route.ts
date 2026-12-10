import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { kwsWebhookSecrets, verifyKwsSignature } from "@/lib/consent/kws-signature";
import { logger } from "@/lib/utils/logger";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface KwsStatusNode {
  verified?: unknown;
  transactionId?: unknown;
  transactionID?: unknown;
}

interface KwsWebhookPayload {
  transactionID?: unknown;
  transactionId?: unknown;
  verified?: unknown;
  externalPayload?: unknown;
  status?: KwsStatusNode;
}

interface KwsWebhookEnvelope {
  name?: unknown;
  data?: KwsWebhookPayload;
  payload?: KwsWebhookPayload;
}

/**
 * Receives signed Epic KWS webhooks (starting with Parent Verification
 * `parent-verified`).
 *
 * Security invariants:
 * - Signature is checked over the exact raw body before JSON.parse.
 * - Fails closed (503) if KWS_WEBHOOK_SECRETS is not configured.
 * - Replay inside the 5-minute signature window is idempotent by transactionID.
 * - Revoked records are never re-activated.
 * - Parent Verification marks `provider: "kws_pv"` only; it never grants
 *   child photo-sharing scopes (those require KWS User Permissions).
 */
export async function POST(request: NextRequest) {
  const secrets = kwsWebhookSecrets();
  if (secrets.length === 0) {
    return Response.json({ error: "KWS webhook not configured" }, { status: 503 });
  }

  const rawBody = await request.text();
  const sigCheck = verifyKwsSignature({
    rawBody,
    header: request.headers.get("x-kws-signature"),
    secrets,
  });
  if (!sigCheck.ok) {
    logger.warn("consent.kws_webhook.invalid_signature", { reason: sigCheck.reason });
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  let body: KwsWebhookEnvelope;
  try {
    body = JSON.parse(rawBody) as KwsWebhookEnvelope;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const eventName = typeof body.name === "string" ? body.name : "";
  if (eventName !== "parent-verified") {
    return Response.json({ ok: true, ignored: "unhandled_event" });
  }

  const eventData = body.payload ?? body.data ?? {};
  const verified = eventData.status?.verified === true || eventData.verified === true;
  const externalPayload =
    typeof eventData.externalPayload === "string" ? eventData.externalPayload.trim() : "";
  const rawTxId =
    eventData.status?.transactionId ??
    eventData.status?.transactionID ??
    eventData.transactionId ??
    eventData.transactionID;
  const transactionId = typeof rawTxId === "string" ? rawTxId.trim() : "";

  if (!verified || !UUID_PATTERN.test(externalPayload)) {
    return Response.json({ ok: true, ignored: "not_applicable" });
  }

  const supabase = await createSupabaseServiceClient();
  const { data: record, error: lookupError } = await supabase
    .from("consent_records")
    .select("id, granted, verified_at, revoked_at, metadata")
    .eq("id", externalPayload)
    .eq("consent_type", "parental")
    .maybeSingle();

  if (lookupError) {
    logger.error("consent.kws_webhook.lookup_failed", { error: lookupError.message });
    return Response.json({ error: "Database error" }, { status: 500 });
  }
  if (!record) {
    return Response.json({ ok: true, ignored: "unknown_record" });
  }
  if (record.revoked_at) {
    return Response.json({ ok: true, ignored: "revoked" });
  }

  const existingMeta =
    record.metadata && typeof record.metadata === "object" && !Array.isArray(record.metadata)
      ? (record.metadata as Record<string, unknown>)
      : {};

  if (record.verified_at && transactionId && existingMeta.provider_ref === transactionId) {
    return Response.json({ ok: true, duplicate: true });
  }

  const nowIso = new Date().toISOString();
  const { error: updateError } = await supabase
    .from("consent_records")
    .update({
      granted: true,
      verified_at: record.verified_at ?? nowIso,
      metadata: {
        ...existingMeta,
        provider: "kws_pv",
        ...(transactionId ? { provider_ref: transactionId } : {}),
        parent_verified_at: nowIso,
      },
    })
    .eq("id", record.id)
    .is("revoked_at", null);

  if (updateError) {
    logger.error("consent.kws_webhook.update_failed", { error: updateError.message });
    return Response.json({ error: "Database error" }, { status: 500 });
  }

  logger.info("consent.kws_webhook.parent_verified", {
    recordId: record.id,
    hasTransactionId: Boolean(transactionId),
  });

  return Response.json({ ok: true });
}
