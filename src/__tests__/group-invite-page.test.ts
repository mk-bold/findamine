/** The invite page: what each visitor sees, and that seeing it joins nothing. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiError } from "@/lib/utils/api-auth";
import type { InvitePreview, InviteState } from "@/lib/groups/invite-rules";

const h = vi.hoisted(() => ({
  viewer: null as null | { id: string; status: string },
  preview: null as unknown,
  limit: vi.fn(),
  load: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: () => {} }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }) }));
vi.mock("@/lib/auth/viewer", () => ({ getViewerRow: async () => h.viewer }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: async () => ({}) }));
vi.mock("@/lib/utils/rate-limit", () => ({ groupInviteLimiter: { check: h.limit } }));
vi.mock("@/lib/groups/invites", () => ({ previewInvite: h.load }));

import InvitePage, { generateMetadata } from "@/app/join/[code]/page";
import { GROUP_SHARING_NOTICE, GROUP_SHARING_VERSION } from "@/lib/groups/sharing-notice";
import { safeNextPath } from "@/lib/utils/safe-next-path";
import { invitePath } from "@/lib/groups/invite-rules";

const CODE = "0123456789abcdef0123456789abcdef";
const open: InvitePreview = { state: "open", group: { name: "Trail Crew", member_count: 4 }, invited_by: "Ada" };
const problem = (state: InviteState): InvitePreview => ({ state, group: null, invited_by: null });

async function page(preview: InvitePreview, viewer: typeof h.viewer = { id: "me", status: "active" }): Promise<string> {
  h.viewer = viewer;
  h.load.mockResolvedValue(preview);
  const html = renderToStaticMarkup(await InvitePage({ params: Promise.resolve({ code: CODE }) }));
  return html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
}

beforeEach(() => {
  vi.stubEnv("FINDAMINE_GROUPS_ENABLED", "1");
  h.limit.mockReset().mockResolvedValue(undefined);
  h.load.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("invite page", () => {
  it("is not found, and gives nothing away, while groups are switched off", async () => {
    vi.stubEnv("FINDAMINE_GROUPS_ENABLED", "");
    await expect(page(open)).rejects.toThrow("NOT_FOUND");
    expect(h.load).not.toHaveBeenCalled();
    expect(generateMetadata()).toEqual({});
  });

  it("asks a signed-in adult to confirm, after saying what members see", async () => {
    const html = await page(open);
    expect(html).toContain("Trail Crew");
    expect(html).toContain("4 members");
    expect(html).toContain("Ada invited you");
    expect(html).toContain(GROUP_SHARING_NOTICE);
    expect(html).toMatch(/<button[^>]*>Agree and join<\/button>/);
  });

  it("names no one when the inviter's name is hidden", async () => {
    const html = await page({ ...open, group: { name: "Trail Crew", member_count: 1 }, invited_by: null });
    expect(html).toContain("Someone in this group invited you");
    expect(html).toContain("1 member");
    expect(html).not.toContain("1 members");
  });

  it("sends signed-out visitors through sign-up or sign-in and back, with no join button", async () => {
    const html = await page({ state: "open", group: { name: "Trail Crew", member_count: null }, invited_by: null }, null);
    const next = encodeURIComponent(invitePath(CODE));
    expect(html).toContain(`href="/register?next=${next}"`);
    expect(html).toContain(`href="/login?next=${next}"`);
    expect(html).toContain(GROUP_SHARING_NOTICE);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("invited you");
    expect(safeNextPath(invitePath(CODE), "/x")).toBe(invitePath(CODE));
  });

  it("treats a blocked account as signed out", async () => {
    await page(problem("cancelled"), { id: "me", status: "suspended" });
    expect(h.load).toHaveBeenCalledWith(expect.anything(), CODE, null);
  });

  it("gives every dead end its own words and no way to join", async () => {
    const states: InviteState[] = ["not_found", "expired", "cancelled", "archived", "removed", "full", "already_member", "not_eligible", "in_study"];
    const pages: string[] = [];
    for (const state of states) pages.push(await page(problem(state)));
    expect(new Set(pages).size).toBe(states.length);
    for (const html of pages) expect(html).not.toContain("<button");
  });

  it("counts every view against the lookup limit and explains a refusal", async () => {
    h.limit.mockRejectedValue(new ApiError(429, "Too many attempts. Please try again in about 4 minutes."));
    const html = await page(open);
    expect(html).toContain("about 4 minutes");
    expect(html).not.toContain("Trail Crew");
    expect(h.load).not.toHaveBeenCalled();
  });

  it("keeps the group out of link previews and search engines", () => {
    expect(generateMetadata()).toEqual({ title: "Group invite", robots: { index: false, follow: false } });
  });
});

describe("the sharing notice", () => {
  it("names what members see and what they never see", () => {
    expect(GROUP_SHARING_VERSION).toBe("v1");
    expect(GROUP_SHARING_NOTICE).toMatch(/display name and photo/);
    expect(GROUP_SHARING_NOTICE).toMatch(/even if your profile hides them/);
    expect(GROUP_SHARING_NOTICE).toMatch(/hide from the group's board at any time/);
    expect(GROUP_SHARING_NOTICE).toMatch(/weekly XP/);
    expect(GROUP_SHARING_NOTICE).toMatch(/finished/);
    expect(GROUP_SHARING_NOTICE).toMatch(/never.*location/);
  });
});
