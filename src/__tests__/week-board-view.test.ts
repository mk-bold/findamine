import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WeekBoardView, type BoardChoice, type WeekBoardViewProps } from "@/components/social/weekly/week-board";
import type { WeekBoard, WeekEntry } from "@/lib/social/weekly-boards";

const row = (name: string | null, rank: number, xp: number, is_you = false): WeekEntry => ({
  user_id: name && `id-${name}`, display_name: name, avatar_url: null, rank, xp, is_you,
});
const YOU = row("Me", 1, 50, true);
const FIRST = { rank: 1, score: 50, gap_to_next: null, tied: false };
const GROUP: BoardChoice = { kind: "group", id: "g1" };
const inGroup = (extra: Partial<NonNullable<WeekBoard["group"]>> = {}) => ({ just_you: false, can_invite: false, last_week: null, ...extra });

/** The visible text of a board. */
function text(board: Partial<WeekBoard>, choice: BoardChoice = GROUP, props: Partial<WeekBoardViewProps> = {}): string {
  const full: WeekBoard = {
    entries: [], me: null, your_row_hidden: false,
    week: { starts_at: "2026-12-28T07:00:00Z", ends_at: "2027-01-04T07:00:00Z" },
    group: choice.kind === "group" ? inGroup() : null,
    ...board,
  };
  const html = renderToStaticMarkup(createElement(WeekBoardView, {
    board: full, choice, title: "Crew", loadedAt: Date.parse("2027-01-01T07:00:00Z"), ...props,
  }));
  return html.replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").replace(/\|+/g, "|");
}

describe("a board with people on it", () => {
  const busy = { entries: [row("Ada", 1, 90), row(null, 2, 70), { ...YOU, rank: 3 }], me: { rank: 3, score: 50, gap_to_next: 20, tied: false } };

  it("shows rank, XP, the gap, and when the week ends", () => {
    const shown = text(busy);
    for (const part of ["#3", "50 XP this week", "20 XP behind #2", "3 days left", "Ends Mon, Jan 4, 12:00 AM Mountain Time", "Anonymous"]) {
      expect(shown).toContain(part);
    }
  });

  it("tells someone without XP how to get on it", () => {
    expect(text({ entries: [row("Ada", 1, 90)] })).toContain("You have no XP this week yet.");
  });

  it("gives a hidden member their place in words, and no row", () => {
    const shown = text({ entries: [row("Ada", 1, 90), row("Bo", 2, 10)], me: { ...busy.me, rank: 2, gap_to_next: 40 }, your_row_hidden: true });
    expect(shown).toContain("40 XP behind Ada");
    expect(shown).toContain("only you see your place");
    expect(shown).not.toContain("|You|");
  });

  it("in the group page's version, keeps the viewer's row past the cut and leaves last week out", () => {
    const entries = [...Array.from({ length: 6 }, (_, i) => row(`P${i}`, i + 1, 100 - i)), { ...YOU, rank: 7 }];
    const last_week = { entries: [row("Zed", 1, 9)], me: null};
    const shown = text({ entries, me: { rank: 7, score: 50, gap_to_next: 45, tied: false }, group: inGroup({ last_week }) }, GROUP, { compact: true });
    expect(shown).toContain("P4");
    expect(shown).not.toContain("|P5|95");
    expect(shown).toContain("|You|");
    expect(shown).toContain("See the full board");
    expect(shown).not.toContain("Last week");
  });
});

describe("quiet weeks", () => {
  it.each<[string, Partial<WeekBoard>, string, boolean]>([
    ["a group of one", { group: inGroup({ just_you: true, can_invite: true }) }, "It's just you in here so far", true],
    ["a group of one that played", { entries: [YOU], me: FIRST, group: inGroup({ just_you: true, can_invite: true }) }, "It's just you in here so far", true],
    ["an empty week", { group: inGroup({ can_invite: true }) }, "No scores on the board yet", false],
    ["only the viewer, who may invite", { entries: [YOU], me: FIRST, group: inGroup({ can_invite: true }) }, "You're the only one on the board so far", true],
    ["only the viewer, who may not", { entries: [YOU], me: FIRST }, "You're the only one on the board so far", false],
  ])("%s", (_, board, title, invites) => {
    const shown = text(board);
    expect(shown).toContain(title);
    expect(shown.includes("Invite someone|")).toBe(invites);
    expect(shown).not.toMatch(/lead|#|won/);
  });

  it.each(["friends", "everyone"] as const)("explains an empty %s board without saying who is missing", (kind) => {
    for (const board of [{}, { entries: [YOU], me: FIRST }]) {
      const shown = text(board, { kind });
      expect(shown).toMatch(/share/);
      expect(shown).not.toMatch(/hidden|hiding|lead|\d+ (friends|players)/);
    }
  });

  it("says so when the viewer's own score is private on the everyone board", () => {
    expect(text({ entries: [YOU], me: FIRST, your_row_hidden: true }, { kind: "everyone" })).toContain("most players don't see you");
  });
});

describe("hidden from a group's board, with nobody else on it", () => {
  it.each([[{}], [{ entries: [YOU], me: FIRST }]])("does not say they are on it, or could be", (board) => {
    const shown = text({ ...board, your_row_hidden: true });
    expect(shown).toContain("No scores on the board yet");
    expect(shown).not.toMatch(/only one|put your name/);
  });
});

describe("last week", () => {
  it("says where the viewer finished, and never who won", () => {
    const won = { entries: [YOU, row("Ada", 2, 20)], me: FIRST};
    expect(text({ group: inGroup({ last_week: won }) })).toMatch(/You finished 1st with 50 XP\.[\s\S]*See your badges/);
    const lost = text({
      group: inGroup({ last_week: { entries: [row("Ada", 1, 90), { ...YOU, rank: 2 }], me: { rank: 2, score: 50, gap_to_next: 40, tied: false } } }),
    });
    expect(lost).toContain("You finished 2nd with 50 XP.");
    expect(lost).not.toMatch(/won|winner|badge/i);
  });
});
