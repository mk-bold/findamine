import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { installDouble, type SupabaseDouble } from "@/__tests__/support/supabase-double";

vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return {
    createSupabaseServiceClient: async () => m.current().client,
    createSupabaseServerClient: async () => m.current().client,
  };
});

import { PUT } from "@/app/api/v1/auth/profile/route";

const TOKEN = "bearer-token-u1";
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const OLD = `${ME}/aaaaaaaa-0000-4000-8000-000000000001.jpg`;
const NEW = `${ME}/aaaaaaaa-0000-4000-8000-000000000002.jpg`;

function put(body: unknown) {
  return PUT(
    new NextRequest("http://localhost/api/v1/auth/profile", {
      method: "PUT",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

function setup(avatarUrl: string | null): SupabaseDouble {
  return installDouble(
    {
      users: [
        {
          id: ME, auth_id: "auth-1", role: "adult", deleted_at: null, display_name: "Ada",
          avatar_url: avatarUrl, profile_visibility: {}, profile_visibility_overrides: {}, metadata: {},
        },
      ],
    },
    { authTokens: { [TOKEN]: { id: "auth-1" } } }
  );
}

const avatarOf = (db: SupabaseDouble) => db.table("users").find((u) => u.id === ME)?.avatar_url;

describe("PUT /api/v1/auth/profile avatar cleanup", () => {
  let errorSpy: { mock: { calls: unknown[][] } };
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("deletes the previous object when the picture is replaced", async () => {
    const db = setup(OLD);
    const res = await put({ avatar_url: NEW });
    expect(res.status).toBe(200);
    expect(avatarOf(db)).toBe(NEW);
    expect(db.removals).toEqual([{ bucket: "avatars", paths: [OLD] }]);
  });

  it("deletes the previous object when the picture is removed", async () => {
    const db = setup(`avatars/${OLD}`);
    const res = await put({ avatar_url: null });
    expect(res.status).toBe(200);
    expect(avatarOf(db)).toBeNull();
    expect(db.removals).toEqual([{ bucket: "avatars", paths: [OLD] }]);
  });

  it("deletes nothing when there was no picture or it is unchanged", async () => {
    const none = setup(null);
    await put({ avatar_url: NEW });
    expect(none.removals).toEqual([]);

    const same = setup(OLD);
    await put({ avatar_url: `avatars/${OLD}` });
    expect(same.removals).toEqual([]);
  });

  it("never deletes a previous value outside the user's own folder", async () => {
    for (const legacy of [
      `${OTHER}/aaaaaaaa-0000-4000-8000-000000000001.jpg`,
      `https://abcdefghijkl.supabase.co/storage/v1/object/public/avatars/${OLD}`,
      "https://tracker.example/pixel.png",
    ]) {
      const db = setup(legacy);
      const res = await put({ avatar_url: null });
      expect(res.status).toBe(200);
      expect(db.removals).toEqual([]);
    }
  });

  it("leaves the avatar alone when the update doesn't touch it", async () => {
    const db = setup(OLD);
    const res = await put({ display_name: "Ada L" });
    expect(res.status).toBe(200);
    expect(avatarOf(db)).toBe(OLD);
    expect(db.removals).toEqual([]);
  });

  it("logs a failed delete but still saves the profile", async () => {
    const db = setup(OLD);
    db.failRemovals = true;
    const res = await put({ avatar_url: null });
    expect(res.status).toBe(200);
    expect(avatarOf(db)).toBeNull();
    expect(errorSpy.mock.calls.some((c) => String(c[0]).includes("profile.avatar.cleanup_failed"))).toBe(true);
  });

  it("refuses URL forms of the caller's own avatar", async () => {
    const db = setup(null);
    const res = await put({ avatar_url: `https://abcdefghijkl.supabase.co/storage/v1/object/sign/avatars/${NEW}?token=x` });
    expect(res.status).toBe(400);
    expect(avatarOf(db)).toBeNull();
  });
});
