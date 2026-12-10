import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  getAuthUser,
  childLookup,
  revokeUpdate,
  storedPhotos,
  storageRemove,
  photoClear,
} = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  childLookup: vi.fn(),
  revokeUpdate: vi.fn(),
  storedPhotos: vi.fn(),
  storageRemove: vi.fn(),
  photoClear: vi.fn(),
}));

vi.mock("@/lib/utils/origin", () => ({ assertTrustedOrigin: vi.fn() }));
vi.mock("@/lib/utils/api-auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/utils/api-auth")>("@/lib/utils/api-auth");
  return { ...actual, getAuthUser };
});
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: vi.fn(async () => ({
    from: (table: string) => {
      if (table === "users") {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({ maybeSingle: childLookup }),
            }),
          }),
        };
      }
      if (table === "consent_records") {
        return {
          update: (payload: unknown) => ({
            eq: () => ({
              eq: () => ({
                is: () => ({ select: () => revokeUpdate(payload) }),
              }),
            }),
          }),
        };
      }
      if (table === "find_photos") {
        return {
          select: () => ({
            eq: () => ({
              not: storedPhotos,
            }),
          }),
          update: (payload: unknown) => ({
            eq: () => ({
              not: () => photoClear(payload),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
    storage: {
      from: () => ({ remove: storageRemove }),
    },
  })),
}));

import { POST } from "@/app/api/v1/consent/parental/revoke/route";

const CHILD_ID = "22222222-2222-4222-8222-222222222222";

function revokeRequest(child_id: string) {
  return new NextRequest("https://findamine.app/api/v1/consent/parental/revoke", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ child_id }),
  });
}

describe("POST /api/v1/consent/parental/revoke", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects non-parents and invalid child ids", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "p1", role: "child" });
    expect((await POST(revokeRequest(CHILD_ID))).status).toBe(403);

    getAuthUser.mockResolvedValueOnce({ id: "p1", role: "parent" });
    expect((await POST(revokeRequest("not-a-uuid"))).status).toBe(400);
  });

  it("rejects a parent trying to revoke another parent's child", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "p1", role: "parent" });
    childLookup.mockResolvedValueOnce({ data: { id: CHILD_ID, parent_id: "other-parent", role: "child" }, error: null });

    const res = await POST(revokeRequest(CHILD_ID));
    expect(res.status).toBe(403);
    expect(revokeUpdate).not.toHaveBeenCalled();
  });

  it("revokes consent records and removes any stored stop photos for that child", async () => {
    getAuthUser.mockResolvedValueOnce({ id: "p1", role: "parent" });
    childLookup.mockResolvedValueOnce({ data: { id: CHILD_ID, parent_id: "p1", role: "child" }, error: null });
    revokeUpdate.mockResolvedValueOnce({ data: [{ id: "c1" }], error: null });
    storedPhotos.mockResolvedValueOnce({
      data: [{ id: "ph1", storage_ref: `${CHILD_ID}/stop1.jpg` }],
      error: null,
    });
    storageRemove.mockResolvedValueOnce({ error: null });
    photoClear.mockResolvedValueOnce({ error: null });

    const res = await POST(revokeRequest(CHILD_ID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, records_revoked: 1, photos_removed: 1 });
    expect(revokeUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ granted: false, revoked_at: expect.any(String) })
    );
    expect(storageRemove).toHaveBeenCalledWith([`${CHILD_ID}/stop1.jpg`]);
    expect(photoClear).toHaveBeenCalledWith({ storage_ref: null, local_only: true });
  });
});
