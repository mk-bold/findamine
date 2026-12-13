import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanTotpCode, describeTotpError, LOST_PHONE_WARNING, TOTP_CODE_LENGTH } from "@/lib/auth/totp";
import { mayUseTotp, totpEnabled } from "@/lib/auth/sign-in-settings";

const { getAuthUser, listFactors, deleteFactor, userRow } = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  listFactors: vi.fn(),
  deleteFactor: vi.fn(),
  userRow: vi.fn(),
}));

vi.mock("@/lib/utils/origin", () => ({ assertTrustedOrigin: vi.fn() }));
vi.mock("@/lib/utils/api-auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/utils/api-auth")>("@/lib/utils/api-auth");
  return { ...actual, getAuthUser };
});
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          is: () => ({ maybeSingle: userRow }),
        }),
      }),
    }),
    auth: {
      admin: {
        mfa: { listFactors, deleteFactor },
      },
    },
  })),
}));

import { DELETE } from "@/app/api/v1/admin/users/[id]/mfa/route";
import { NextRequest } from "next/server";

describe("totp helpers", () => {
  it("strips non-digits and caps at 6 digits", () => {
    expect(cleanTotpCode("12 3-45678")).toBe("123456");
    expect(TOTP_CODE_LENGTH).toBe(6);
  });

  it("explains common TOTP errors in plain language", () => {
    expect(describeTotpError({ code: "mfa_verification_failed" })).toMatch(/didn't match/i);
    expect(describeTotpError({ code: "insufficient_aal" })).toMatch(/authenticator app/i);
    expect(describeTotpError({ status: 429 })).toMatch(/too many/i);
  });

  it("warns about no backup codes at setup", () => {
    expect(LOST_PHONE_WARNING).toMatch(/backup codes/i);
    expect(LOST_PHONE_WARNING).toMatch(/admin/i);
  });

  it("gates TOTP behind FINDAMINE_TOTP_ENABLED=1 and blocks child accounts", () => {
    const prev = process.env.FINDAMINE_TOTP_ENABLED;
    delete process.env.FINDAMINE_TOTP_ENABLED;
    expect(totpEnabled()).toBe(false);
    process.env.FINDAMINE_TOTP_ENABLED = "1";
    expect(totpEnabled()).toBe(true);
    if (prev === undefined) delete process.env.FINDAMINE_TOTP_ENABLED;
    else process.env.FINDAMINE_TOTP_ENABLED = prev;

    expect(mayUseTotp("child")).toBe(false);
    expect(mayUseTotp("teen")).toBe(true);
    expect(mayUseTotp("adult")).toBe(true);
  });
});

describe("DELETE /api/v1/admin/users/[id]/mfa", () => {
  beforeEach(() => vi.clearAllMocks());

  const req = () => new NextRequest("https://findamine.app/api/v1/admin/users/u2/mfa", { method: "DELETE" });

  it("rejects non-admins and self-removal", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "u1", role: "player" });
    const res1 = await DELETE(req(), { params: Promise.resolve({ id: "u2" }) });
    expect(res1.status).toBe(403);

    getAuthUser.mockResolvedValueOnce({ id: "u1", role: "admin" });
    const res2 = await DELETE(req(), { params: Promise.resolve({ id: "u1" }) });
    expect(res2.status).toBe(400);
  });

  it("removes all enrolled factors for the target user", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "u1", role: "admin" });
    userRow.mockResolvedValueOnce({ data: { id: "u2", auth_id: "auth-u2" }, error: null });
    listFactors.mockResolvedValueOnce({ data: { factors: [{ id: "f1" }, { id: "f2" }] }, error: null });
    deleteFactor.mockResolvedValue({ error: null });

    const res = await DELETE(req(), { params: Promise.resolve({ id: "u2" }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ removed: 2 });
    expect(deleteFactor).toHaveBeenCalledTimes(2);
    expect(deleteFactor).toHaveBeenCalledWith({ id: "f1", userId: "auth-u2" });
    expect(deleteFactor).toHaveBeenCalledWith({ id: "f2", userId: "auth-u2" });
  });
});
