/**
 * The group screens (issue #59): the release switch, what each role is
 * offered, and the loading, empty and error states. Clicking through them is
 * covered by hand in a browser; there is no DOM here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GroupLoad } from "@/lib/groups/use-group-load";
import type { GroupDetail, GroupMemberView } from "@/lib/groups/read";
import type { GroupRole, GroupStatus } from "@/lib/groups/membership";

const h = vi.hoisted(() => ({ loads: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/groups",
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));
vi.mock("@/lib/groups/use-group-load", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/groups/use-group-load")>()),
  useGroupLoad: (path: string) => ({ load: h.loads[path] ?? { status: "loading" }, reload: () => {}, retry: () => {} }),
}));

import GroupsPage, { generateMetadata } from "@/app/(app)/groups/page";
import NewGroupPage from "@/app/(app)/groups/new/page";
import GroupPage from "@/app/(app)/groups/[id]/page";
import GroupInvitePage from "@/app/(app)/groups/[id]/invite/page";
import GroupSettingsPage from "@/app/(app)/groups/[id]/settings/page";
import { SettingsList } from "@/app/(app)/dashboard/profile/settings-list";
import { ClientFlagsProvider } from "@/lib/features/client-flags";
import { blockConsequences, groupAbilities, memberActions, sortMembers } from "@/lib/groups/abilities";
import { isListed } from "@/lib/groups/read";
import { GROUPS_STUDY_MESSAGE, inviteCodeFrom, invitePath } from "@/lib/groups/invite-rules";
import { GROUP_SHARING_NOTICE } from "@/lib/groups/sharing-notice";
import { toGroupLoad } from "@/lib/groups/use-group-load";
import { displayAvatarUrls } from "@/lib/media/avatar-display";

const API = "/api/v1/groups";
const ID = "g1";
const person = (user_id: string, extra: Partial<GroupMemberView> = {}): GroupMemberView => ({
  member_id: `m-${user_id}`, user_id, is_you: user_id === "me", role: "member", joined_at: "2026-12-03T12:00:00Z",
  display_name: user_id, avatar_url: null, finished_hunts: null, ...extra,
});
/** As the API sends someone the viewer may not see the name of. */
const unnamed = (key: string, extra: Partial<GroupMemberView> = {}) => person(key, { user_id: null, display_name: null, ...extra });
function detail(role: GroupRole, others: GroupMemberView[] = [person("Ada")], extra: Partial<GroupDetail> = {}, status: GroupStatus = "active"): GroupDetail {
  return {
    group: { id: ID, name: "Trail Crew", status, created_at: "", archived_at: null, your_role: role, member_count: others.length + 1 },
    sharing_agreed: true,
    members: [person("me", { role, finished_hunts: 0 }), ...others],
    ...extra,
  };
}
const ready = <T,>(data: T): GroupLoad<T> => ({ status: "ready", data });
const html = (el: ReactElement): string =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** Who has an options button, in order. */
const options = (page: string) => [...page.matchAll(/aria-label="Options for ([^,"]+)/g)].map((m) => m[1]);

const params = Promise.resolve({ id: ID });
const none = Promise.resolve({});
const home = async (d: GroupDetail, query: { joined?: string } = {}) => {
  h.loads[`${API}/${ID}`] = ready(d);
  return html(await GroupPage({ params, searchParams: Promise.resolve(query) }));
};
const settings = async (d: GroupDetail) => {
  h.loads[`${API}/${ID}`] = ready(d);
  h.loads[`${API}/${ID}/board-visibility`] = ready({ board_visibility: "shown" });
  const page = await GroupSettingsPage({ params });
  return html(ClientFlagsProvider({ flags: { journal: false, groups: true, weeklyBoards: true, huntWorkspace: false }, children: page }));
};
const invite = async (d: GroupDetail, invites: unknown[], query: { new?: string } = {}) => {
  h.loads[`${API}/${ID}`] = ready(d);
  h.loads[`${API}/${ID}/invites`] = ready({ invites });
  return html(await GroupInvitePage({ params, searchParams: Promise.resolve(query) }));
};

beforeEach(() => {
  vi.stubEnv("FINDAMINE_GROUPS_ENABLED", "1");
  h.loads = {};
});
afterEach(() => vi.unstubAllEnvs());

describe("the release switch", () => {
  it("makes every page not found, with no title, unless it is exactly 1", async () => {
    for (const value of ["", "0", "true"]) {
      vi.stubEnv("FINDAMINE_GROUPS_ENABLED", value);
      expect(() => GroupsPage()).toThrow("NOT_FOUND");
      expect(() => NewGroupPage()).toThrow("NOT_FOUND");
      await expect(GroupPage({ params, searchParams: none })).rejects.toThrow("NOT_FOUND");
      await expect(GroupInvitePage({ params, searchParams: none })).rejects.toThrow("NOT_FOUND");
      await expect(GroupSettingsPage({ params })).rejects.toThrow("NOT_FOUND");
      expect(generateMetadata()).toEqual({});
    }
  });

  it("of the weekly boards shows or hides everything about them on the group screens", async () => {
    h.loads[`${API}/${ID}`] = ready(detail("member"));
    h.loads[`${API}/${ID}/board-visibility`] = ready({ board_visibility: "shown" });
    const draw = async (page: Promise<ReactElement>, weeklyBoards: boolean) =>
      html(ClientFlagsProvider({ flags: { journal: false, groups: true, weeklyBoards, huntWorkspace: false }, children: await page }));
    const homePage = () => GroupPage({ params, searchParams: none });
    expect(await draw(homePage(), true)).toContain("Loading this week's board");
    expect(await draw(homePage(), false)).not.toMatch(/board|mt-7 empty:hidden/i);
    expect(await draw(GroupSettingsPage({ params }), true)).toContain("Weekly board");
    expect(await draw(GroupSettingsPage({ params }), false)).not.toMatch(/board/i);
  });

  it("decides whether Profile links to groups", () => {
    const profile = (groups: boolean) =>
      html(ClientFlagsProvider({ flags: { journal: false, groups, weeklyBoards: false, huntWorkspace: false }, children: createElement(SettingsList, { role: "adult" }) }));
    expect(profile(true)).toContain('href="/groups"');
    expect(profile(false)).not.toContain("/groups");
  });
});

describe("loads", () => {
  it("tells a refusal, a missing group, an ended session and a failure apart", () => {
    const fail = (status: number, error = "x") => toGroupLoad({ ok: false, status, error });
    expect(fail(403, GROUPS_STUDY_MESSAGE)).toEqual({ status: "blocked", message: GROUPS_STUDY_MESSAGE });
    expect(fail(404)).toEqual({ status: "missing" });
    expect(fail(401)).toEqual({ status: "signed_out" });
    expect(fail(0, "offline")).toEqual({ status: "error", message: "offline" });
    expect(fail(500, "Internal server error")).toEqual({ status: "error", message: null });
  });

  it("announces loading, and gives a failure an alert and a retry", () => {
    expect(html(GroupsPage())).toMatch(/role="status"[^>]*>Loading your groups/);
    h.loads[API] = { status: "error", message: null };
    const failed = html(GroupsPage());
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("We couldn't load your groups.");
    expect(failed).toContain("Try again");
  });

  it("explains a study pause calmly, with nothing to press that can't work", () => {
    h.loads[API] = { status: "blocked", message: GROUPS_STUDY_MESSAGE };
    const page = html(GroupsPage());
    expect(page).toContain(GROUPS_STUDY_MESSAGE);
    expect(page).not.toContain('role="alert"');
    expect(page).not.toMatch(/Try again|\/groups\/new|Open invite/);
  });

  it("says the same for a closed group and one you're not in", async () => {
    h.loads[`${API}/${ID}`] = { status: "missing" };
    expect(html(await GroupPage({ params, searchParams: none }))).toContain("It may have closed, or you're not a member of it anymore.");
  });
});

describe("the list", () => {
  it("offers a first group or an invite when there is none", () => {
    h.loads[API] = ready({ groups: [] });
    const page = html(GroupsPage());
    expect(page).toContain('href="/groups/new"');
    expect(page).toContain("Open invite");
  });

  it("links each group, with its size and what you are in it", () => {
    const one = detail("owner", []).group;
    h.loads[API] = ready({ groups: [one, { ...one, id: "g2", name: "Book Club", your_role: "member", member_count: 8 }] });
    const page = html(GroupsPage());
    expect(page).toContain('href="/groups/g1"');
    expect(page).toContain("1 member · Owner");
    expect(page).toMatch(/8 members<\/span>/);
  });

  it("finds the code in whatever was pasted, and nothing else", () => {
    const code = "0123456789abcdef0123456789abcdef";
    for (const text of [code, `https://findamine.app${invitePath(code)}`, ` findamine.app/join/${code}?x=1 `, invitePath(code).toUpperCase().replace("JOIN", "join")]) {
      expect(inviteCodeFrom(text)).toBe(code);
    }
    for (const text of ["", "hello", code.slice(1), `${code}0`, "https://findamine.app/join/", `see ${code} there`]) {
      expect(inviteCodeFrom(text)).toBeNull();
    }
  });
});

describe("creating", () => {
  it("shows the notice, and one button that agrees to it", () => {
    const page = html(NewGroupPage());
    expect(page).toContain(GROUP_SHARING_NOTICE);
    expect(page).toMatch(/<button type="submit"[^>]*aria-describedby="sharing-text"[^>]*>Agree and create group<\/button>/);
  });
});

describe("group home", () => {
  it("offers invites to the owner and moderators only", async () => {
    for (const role of ["owner", "moderator"] as const) expect(await home(detail(role))).toContain(`href="/groups/${ID}/invite"`);
    const member = await home(detail("member"));
    expect(member).not.toContain("/invite");
    expect(member).toContain("Your settings");
  });

  it("copes with no owner in sight, no names and no counts, without remark", async () => {
    const page = await home(detail("member", [unnamed("x"), unnamed("y")]));
    expect(page.match(/>Explorer</g)).toHaveLength(2);
    expect(page).toContain("0 hunts finished");
    expect(page.match(/finished/g)).toHaveLength(1);
    expect(page.replace(/<[^>]*>/g, " ")).not.toMatch(/owner|hidden|private|blocked|study|unknown/i);
  });

  it("draws nothing for the hunt until it exists, or for the board outside its switch", async () => {
    expect(await home(detail("owner"))).not.toMatch(/coming soon|weekly|standings/i);
  });

  it("asks for a current agreement only when there isn't one", async () => {
    expect(await home(detail("member"))).not.toContain(GROUP_SHARING_NOTICE);
    const page = await home(detail("member", [], { sharing_agreed: false }));
    expect(page).toContain(GROUP_SHARING_NOTICE);
    expect(page).toContain("I agree to share this");
  });

  it("welcomes someone who just joined", async () => {
    expect(await home(detail("member"), { joined: "1" })).toContain("You're in. Welcome to Trail Crew.");
    expect(await home(detail("member"))).not.toContain("You're in.");
  });

  it("offers report and block on everyone with a name but yourself, whatever your role", async () => {
    for (const role of ["owner", "moderator", "member"] as const) {
      expect(options(await home(detail(role, [person("Ada"), unnamed("x"), person("Bo")])))).toEqual(["Ada", "Bo"]);
    }
  });

  it("lets everyone but the owner report the group", async () => {
    for (const role of ["moderator", "member"] as const) expect(await home(detail(role))).toContain("Report this group");
    expect(await home(detail("owner"))).not.toContain("Report this group");
  });

  it("does not link anyone to their profile", async () => {
    expect(await home(detail("member"))).not.toContain("/profile/");
    expect(await settings(detail("owner"))).not.toContain("/profile/");
  });

  it("is read-only once archived", async () => {
    const page = await home(detail("owner", [], { sharing_agreed: false }, "archived"));
    expect(page).toContain("This group is archived");
    expect(page).not.toMatch(/\/invite|I agree/);
  });
});

describe("who may do what", () => {
  const viewer = (your_role: GroupRole, status: GroupStatus = "active") => ({ your_role, status });

  it("matches the rules in the database", () => {
    const [owner, moderator, member] = (["owner", "moderator", "member"] as const).map((role) => ({ is_you: false, role }));
    expect(memberActions(viewer("owner"), moderator)).toEqual({ newRole: "member", remove: true });
    expect(memberActions(viewer("owner"), member)).toEqual({ newRole: "moderator", remove: true });
    expect(memberActions(viewer("moderator"), member)).toEqual({ newRole: null, remove: true });
    const nothing = { newRole: null, remove: false };
    for (const target of [owner, moderator]) expect(memberActions(viewer("moderator"), target)).toEqual(nothing);
    for (const target of [owner, moderator, member]) {
      expect(memberActions(viewer("member"), target)).toEqual(nothing);
      expect(memberActions(viewer("owner", "archived"), target)).toEqual(nothing);
    }
    expect(memberActions(viewer("owner"), { is_you: true, role: "owner" })).toEqual(nothing);
    expect(memberActions(viewer("moderator"), { is_you: true, role: "moderator" })).toEqual(nothing);
  });

  it("lets everyone leave except the owner of an open group", () => {
    expect(groupAbilities(viewer("owner")).leave).toBe(false);
    for (const v of [viewer("moderator"), viewer("member"), viewer("owner", "archived")]) expect(groupAbilities(v).leave).toBe(true);
  });

  it("lists the owner first, then moderators, keeping the order they joined", () => {
    const list = [person("a"), person("b", { role: "moderator" }), person("c"), person("d", { role: "owner" })];
    expect(sortMembers(list).map((m) => m.user_id)).toEqual(["d", "b", "a", "c"]);
  });
});

describe("what blocking does in a group", () => {
  const text = (viewer: GroupRole, target: GroupRole, weeklyBoards = true) => blockConsequences("Ada", viewer, target, weeklyBoards);

  it("covers the list and the board, and that both stay", () => {
    expect(text("member", "member")).toContain("the member list or the weekly board of any group you share");
    expect(text("member", "member")).toContain("You both stay in the group, and we don't tell them.");
    expect(text("member", "member", false)).not.toMatch(/board/);
  });

  it("mentions the row without a name to whoever will have one, or be one", () => {
    expect(text("member", "member")).not.toMatch(/no name/);
    for (const viewer of ["owner", "moderator"] as const) expect(text(viewer, "member")).toContain("you'll still see a row for them, with no name");
    for (const target of ["owner", "moderator"] as const) expect(text("member", target)).toContain("Ada helps run this group and will still see a row for you, with no name");
  });

  it("applies the same two exceptions as the member list", () => {
    for (const role of ["owner", "moderator", "member"] as const) {
      expect(/you'll still see/.test(text(role, "member"))).toBe(isListed(role, true));
      expect(/will still see a row for you/.test(text("member", role))).toBe(isListed(role, true));
    }
  });
});

describe("settings", () => {
  const others = [person("Ada", { role: "moderator" }), person("Bo"), unnamed("x")];

  it("gives the owner everything but leaving, and says what to do first", async () => {
    const page = await settings(detail("owner", others));
    expect(options(page)).toEqual(["Ada", "Bo", "Explorer"]);
    for (const text of ["Save name", "Hand over the group", "Archive the group", "Invite links"]) expect(page).toContain(text);
    expect(page).toContain("Hand it over or archive it above, and then you can leave.");
    expect(page).not.toContain(">Leave group</button>");
  });

  it("gives a moderator members, invites and leaving", async () => {
    const page = await settings(detail("moderator", others));
    // Ada is a moderator too: nothing to manage, but she can be reported and blocked.
    expect(options(page)).toEqual(["Ada", "Bo", "Explorer"]);
    expect(page).toContain(">Leave group</button>");
    expect(page).not.toMatch(/Save name|Hand over|Archive/);
  });

  it("gives a member their own settings only", async () => {
    const page = await settings(detail("member", others));
    expect(options(page)).toEqual([]);
    expect(page).toContain(">Leave group</button>");
    expect(page).not.toMatch(/Save name|Hand over|Archive|Invite|Bo</);
  });

  it("explains hiding from the board without promising it is secret", async () => {
    const page = await settings(detail("member", others));
    expect(page).toMatch(/role="switch" aria-checked="true"/);
    expect(page).toContain("people may notice you aren't on the board");
    expect(page).not.toMatch(/secret|nobody will|won't know/i);
  });

  it("has nobody to hand over to in a group of one", async () => {
    const page = await settings(detail("owner", []));
    expect(page).toContain("There's nobody here to hand it to right now.");
    expect(page).not.toContain("<select");
  });
});

describe("inviting", () => {
  const link = (id: string, name: string | null, is_you = false) => ({
    id, url: `https://findamine.app/join/${id}`, created_at: "", expires_at: "2027-01-07T12:00:00Z", created_by: { name, is_you },
  });

  it("is where creating a group ends, with the link ready to send", async () => {
    const page = await invite(detail("owner", []), [link("a", null, true)], { new: "1" });
    expect(page).toContain("Trail Crew is ready");
    expect(page).toContain('value="https://findamine.app/join/a"');
    expect(page).toContain("Copy link");
    expect(page).toContain("Go to the group");
  });

  it("lists the other links, each with its own off button, and names a maker only when there is a name", async () => {
    const page = await invite(detail("moderator"), [link("a", "Ada"), link("b", null)]);
    expect(page).toContain("Made by Ada.");
    expect(page.match(/Made by/g)).toHaveLength(1);
    expect(page.match(/>Turn off link</g)).toHaveLength(2);
  });

  it("offers to make a link when none works", async () => {
    const page = await invite(detail("owner"), []);
    expect(page).toContain("Make an invite link");
    expect(page).not.toContain("Copy link");
  });

  it("tells a member who to ask", async () => {
    const page = await invite(detail("member"), []);
    expect(page).toContain("Ask one of them");
    expect(page).not.toContain("<button");
  });
});

describe("member photos", () => {
  const client = (createSignedUrls: (paths: string[]) => Promise<{ data: { path: string; signedUrl: string }[] | null; error: unknown }>) => ({
    storage: { from: () => ({ createSignedUrls }) },
  });

  it("signs a whole list in one request and leaves out what can't be shown", async () => {
    const sign = vi.fn(async (paths: string[]) => ({
      data: paths.map((path) => ({ path, signedUrl: path === "u2/b.png" ? "" : `signed:${path}` })), error: null,
    }));
    const urls = await displayAvatarUrls(client(sign), ["u1/a.png", "avatars/u1/a.png", null, "https://evil.test/x.png", "u2/b.png"]);
    expect(sign).toHaveBeenCalledTimes(1);
    expect([...urls]).toEqual([["u1/a.png", "signed:u1/a.png"], ["avatars/u1/a.png", "signed:u1/a.png"]]);
  });

  it("falls back to no photos when signing fails, and asks nothing for an empty list", async () => {
    const broken = vi.fn(async () => {
      throw new Error("down");
    });
    expect((await displayAvatarUrls(client(broken), ["u1/a.png"])).size).toBe(0);
    broken.mockClear();
    expect((await displayAvatarUrls(client(broken), [null])).size).toBe(0);
    expect(broken).not.toHaveBeenCalled();
  });
});
