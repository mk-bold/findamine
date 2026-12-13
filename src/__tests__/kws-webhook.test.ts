import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { readKwsConfig, sendParentVerificationEmail } from "@/lib/consent/kws-client";
import { evaluateChildPermission } from "@/lib/consent/child-permissions";

const { selectRow, updateRow } = vi.hoisted(() => ({
  selectRow: vi.fn(),
  updateRow: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: selectRow,
          }),
        }),
      }),
      update: (payload: unknown) => ({
        eq: () => ({
          is: () => updateRow(payload),
        }),
      }),
    }),
  })),
}));

import { POST } from "@/app/api/v1/consent/kws/webhook/route";

const SECRET = "whsec_test_123";
const RECORD_ID = "11111111-1111-4111-8111-111111111111";

function signedRequest(rawBody: string, secret = SECRET, tsMs = Date.now()) {
  const sig = createHmac("sha256", secret).update(`${tsMs}.${rawBody}`).digest("hex");
  return new NextRequest("https://findamine.app/api/v1/consent/kws/webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-kws-signature": `t=${tsMs},v1=${sig}`,
    },
    body: rawBody,
  });
}

describe("POST /api/v1/consent/kws/webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("KWS_WEBHOOK_SECRETS", SECRET);
  });

  it("fails closed with 503 when webhook secrets are unconfigured", async () => {
    vi.stubEnv("KWS_WEBHOOK_SECRETS", "");
    const res = await POST(signedRequest("{}"));
    expect(res.status).toBe(503);
  });

  it("rejects missing or invalid signatures with 401", async () => {
    const req = new NextRequest("https://findamine.app/api/v1/consent/kws/webhook", {
      method: "POST",
      body: "{}",
    });
    expect((await POST(req)).status).toBe(401);
    expect((await POST(signedRequest("{}", "wrong_secret"))).status).toBe(401);
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await POST(signedRequest("not-json"));
    expect(res.status).toBe(400);
  });

  it("records parent verification without granting photo_upload scope", async () => {
    selectRow.mockResolvedValueOnce({
      data: { id: RECORD_ID, granted: false, verified_at: null, revoked_at: null, metadata: {} },
      error: null,
    });
    updateRow.mockResolvedValueOnce({ error: null });

    const payload = JSON.stringify({
      name: "parent-verified",
      time: 1765000000,
      data: { transactionID: "txn_abc", verified: true, externalPayload: RECORD_ID },
    });
    const res = await POST(signedRequest(payload));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const written = updateRow.mock.calls[0][0] as {
      granted: boolean;
      verified_at: string;
      metadata: Record<string, unknown>;
    };
    expect(written.granted).toBe(true);
    expect(written.metadata.provider).toBe("kws_pv");
    expect(written.metadata.provider_ref).toBe("txn_abc");

    // Parent Verification alone must NOT unlock child photo sharing.
    const decision = evaluateChildPermission({
      role: "child",
      permission: "photo_upload",
      featureEnabled: true,
      records: [{ consent_type: "parental", granted: true, verified_at: written.verified_at, revoked_at: null, metadata: written.metadata }],
    });
    expect(decision).toEqual({ allowed: false, reason: "method_insufficient" });
  });

  it("is idempotent on replay of the same transactionID", async () => {
    selectRow.mockResolvedValueOnce({
      data: {
        id: RECORD_ID,
        granted: true,
        verified_at: "2026-12-09T00:00:00Z",
        revoked_at: null,
        metadata: { provider: "kws_pv", provider_ref: "txn_abc" },
      },
      error: null,
    });

    const payload = JSON.stringify({
      name: "parent-verified",
      data: { transactionID: "txn_abc", verified: true, externalPayload: RECORD_ID },
    });
    const res = await POST(signedRequest(payload));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, duplicate: true });
    expect(updateRow).not.toHaveBeenCalled();
  });

  it("never re-activates a revoked consent record", async () => {
    selectRow.mockResolvedValueOnce({
      data: {
        id: RECORD_ID,
        granted: false,
        verified_at: null,
        revoked_at: "2026-12-08T00:00:00Z",
        metadata: {},
      },
      error: null,
    });

    const payload = JSON.stringify({
      name: "parent-verified",
      data: { transactionID: "txn_new", verified: true, externalPayload: RECORD_ID },
    });
    const res = await POST(signedRequest(payload));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ignored: "revoked" });
    expect(updateRow).not.toHaveBeenCalled();
  });
});

describe("kws-client", () => {
  it("returns null config when required env vars are missing", () => {
    expect(readKwsConfig({})).toBeNull();
  });

  it("fetches an OAuth token and posts send-email with externalPayload", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "tok_1" }), { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 202 }));

    const result = await sendParentVerificationEmail(
      { parentEmail: "p@example.test", externalPayload: RECORD_ID },
      {
        config: { orgId: "org1", clientId: "cid", clientSecret: "sec", apiHost: "https://kws.test" },
        fetchImpl: fetchMock as unknown as typeof fetch,
      }
    );
    expect(result).toEqual({ sent: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe("https://kws.test/v1/orgs/org1/parent-verification/send-email");
  });
});
