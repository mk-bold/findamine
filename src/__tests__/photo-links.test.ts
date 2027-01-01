import { describe, expect, it } from "vitest";
import { keepPhotoLinks } from "@/components/social/weekly/photo-links";
import type { WeekBoard } from "@/lib/social/weekly-boards";

const MINUTE = 60_000;
const board = (...links: (string | null)[]): WeekBoard => {
  const entries = links.map((avatar_url, i) => ({ user_id: `u${i}`, display_name: `P${i}`, avatar_url, rank: i + 1, xp: 9 - i, is_you: false }));
  return {
    entries, me: null, your_row_hidden: false, week: { starts_at: "", ends_at: "" },
    group: { just_you: false, can_invite: false, last_week: { entries, me: null } },
  };
};
const links = (b: WeekBoard) => [b.entries, b.group!.last_week!.entries].map((e) => e.map((x) => x.avatar_url));

describe("keepPhotoLinks", () => {
  it("keeps the link on screen for the same photo, and takes new and removed photos", () => {
    const kept = keepPhotoLinks({ board: board("/a?t=1", "/b?t=1", "/c?t=1"), since: 0 }, board("/a?t=2", "/b2?t=2", null), MINUTE);
    expect(links(kept.board)).toEqual([["/a?t=1", "/b2?t=2", null], ["/a?t=1", "/b2?t=2", null]]);
    expect(kept.since).toBe(0);
  });

  it("takes fresh links before the old ones expire", () => {
    const fresh = keepPhotoLinks({ board: board("/a?t=1"), since: 0 }, board("/a?t=2"), 31 * MINUTE);
    expect(links(fresh.board)[0]).toEqual(["/a?t=2"]);
    expect(fresh.since).toBe(31 * MINUTE);
  });
});
