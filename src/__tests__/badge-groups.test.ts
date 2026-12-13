import { describe, expect, it } from "vitest";
import { categoryLabel, earnedLabel, groupBadges, type BadgeProgress } from "@/app/(app)/dashboard/badges/badge-groups";

function badge(name: string, category: string, earnedAt: string | null = null): BadgeProgress {
  return { id: name, code: name, name, description: "", category, icon_url: null, earned: earnedAt !== null, earned_at: earnedAt };
}

const BADGES = [
  badge("Top Team", "competition"),
  badge("Trail Mix", "nature"),
  badge("Bird Watcher", "nature", "2026-12-01T10:00:00Z"),
  badge("Leaf Peeper", "nature", "2026-12-03T10:00:00Z"),
  badge("Early Bird", "consistency"),
  badge("Weekly Warrior", "consistency", "2026-11-20T10:00:00Z"),
];

describe("badge groups", () => {
  it("labels categories in plain words", () => {
    expect(categoryLabel("physical")).toBe("Physical");
    expect(categoryLabel("team_play")).toBe("Team play");
    expect(categoryLabel("")).toBe("Other");
  });

  it("puts started categories first, then the rest by name", () => {
    expect(groupBadges(BADGES, "all").map((g) => g.category)).toEqual(["nature", "consistency", "competition"]);
  });

  it("leads each category with earned badges, newest first", () => {
    const nature = groupBadges(BADGES, "all")[0];
    expect(nature.badges.map((b) => b.name)).toEqual(["Leaf Peeper", "Bird Watcher", "Trail Mix"]);
  });

  it("counts the whole category whatever the filter shows", () => {
    const nature = groupBadges(BADGES, "locked").find((g) => g.category === "nature");
    expect(nature).toMatchObject({ earned: 2, total: 3 });
    expect(nature?.badges.map((b) => b.name)).toEqual(["Trail Mix"]);
  });

  it("leaves out a category the filter empties", () => {
    expect(groupBadges(BADGES, "earned").map((g) => g.category)).toEqual(["nature", "consistency"]);
    expect(groupBadges([], "all")).toEqual([]);
  });

  it("files a badge with no category under Other", () => {
    expect(groupBadges([badge("Mystery", "")], "all")[0]).toMatchObject({ category: "other", label: "Other" });
  });

  it("formats the earned date and tolerates a bad one", () => {
    expect(earnedLabel("2026-12-03T10:00:00Z", "UTC")).toBe("Earned Dec 3, 2026");
    expect(earnedLabel(null)).toBe("");
    expect(earnedLabel("not a date")).toBe("");
  });
});
