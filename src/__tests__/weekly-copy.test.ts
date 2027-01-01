import { describe, expect, it } from "vitest";
import { finishLine, ordinal, standingLine, timeLeft, weekEnds } from "@/lib/social/weekly-copy";
import type { WeekEntry, WeekStandings } from "@/lib/social/weekly-boards";

const row = (name: string | null, rank: number, xp: number, is_you = false): WeekEntry => ({
  user_id: name, display_name: name, avatar_url: null, rank, xp, is_you,
});
const board = (entries: WeekEntry[], me: WeekStandings["me"]): WeekStandings => ({ entries, me });

describe("when the week ends", () => {
  const end = "2027-01-04T07:00:00Z";
  it.each([
    ["2027-01-01T06:00:00Z", "3 days left"],
    ["2027-01-02T07:00:00Z", "2 days left"],
    ["2027-01-02T07:00:01Z", "47 hours left"],
    ["2027-01-04T06:00:00Z", "1 hour left"],
    ["2027-01-04T06:00:01Z", "Less than an hour left"],
    ["2027-01-04T07:00:00Z", "Week over"],
  ])("at %s says %s", (now, text) => expect(timeLeft(end, Date.parse(now))).toBe(text));

  it("names the Monday in Mountain Time, in summer and winter", () => {
    expect(weekEnds(end)).toBe("Ends Mon, Jan 4, 12:00 AM Mountain Time");
    expect(weekEnds("2026-07-06T06:00:00Z")).toBe("Ends Mon, Jul 6, 12:00 AM Mountain Time");
  });
});

describe("where the viewer stands", () => {
  it("gives the gap to the next person by name", () => {
    expect(standingLine(board([row("Ada", 1, 90), row("Me", 2, 50, true)], { rank: 2, score: 50, gap_to_next: 40, tied: false })))
      .toBe("40 XP behind Ada");
  });
  it("uses the rank when several share it or the name is private", () => {
    const me = { rank: 3, score: 50, gap_to_next: 40, tied: false };
    expect(standingLine(board([row("Ada", 1, 90), row("Bo", 1, 90), row("Me", 3, 50, true)], me))).toBe("40 XP behind #1");
    expect(standingLine(board([row(null, 1, 90), row("Me", 2, 50, true)], { ...me, rank: 2 }))).toBe("40 XP behind #1");
  });
  it("says when a rank is shared", () => {
    expect(standingLine(board([row("Ada", 1, 90), row("Bo", 2, 50), row("Me", 2, 50, true)], { rank: 2, score: 50, gap_to_next: 40, tied: true })))
      .toBe("Tied, and 40 XP behind Ada");
    expect(standingLine(board([row("Ada", 1, 90), row("Me", 1, 90, true)], { rank: 1, score: 90, gap_to_next: null, tied: true })))
      .toBe("Tied for the lead");
  });
  it("gives the lead when nobody is ahead", () => {
    expect(standingLine(board([row("Me", 1, 90, true), row("Ada", 2, 50)], { rank: 1, score: 90, gap_to_next: null, tied: false })))
      .toBe("In the lead, 40 XP ahead of Ada");
  });
  it("never calls being alone a win, and says nothing without XP", () => {
    expect(standingLine(board([row("Me", 1, 90, true)], { rank: 1, score: 90, gap_to_next: null }))).toBeNull();
    expect(standingLine(board([row("Ada", 1, 90)], null))).toBeNull();
  });
  it("sums up last week", () => {
    const me = { rank: 2, score: 50, gap_to_next: 40, tied: false };
    expect(finishLine(board([row("Ada", 1, 90), row("Me", 2, 50, true)], me))).toBe("You finished 2nd with 50 XP");
    expect(finishLine(board([row("Ada", 1, 90), row("Me", 2, 50, true)], { ...me, tied: true }))).toBe("You finished tied for 2nd with 50 XP");
    expect(finishLine(board([row("Me", 1, 50, true)], { ...me, rank: 1 }))).toBe("You earned 50 XP");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 111].map(ordinal)).toEqual(
      ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "103rd", "111th"]
    );
  });
});
