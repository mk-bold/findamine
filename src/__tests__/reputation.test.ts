import { describe, expect, it } from "vitest";
import { computeHuntReputation, reputationEnabled } from "@/lib/hunts/reputation";

describe("creator & clue reputation", () => {
  it("excludes creator self-ratings, ineligible users, and duplicate ratings", () => {
    const eligible = new Set(["creator1", "u1", "u2", "u3", "u4", "u5"]);
    const summary = computeHuntReputation({
      creatorId: "creator1",
      eligibleUserIds: eligible,
      completionCount: 12,
      ratings: [
        { user_id: "creator1", rating: 5 }, // self-rating ignored
        { user_id: "fake_bot", rating: 5 }, // no completed session -> ignored
        { user_id: "u1", rating: 1 },
        { user_id: "u1", rating: 5 }, // duplicate -> latest wins (5)
        { user_id: "u2", rating: 4 },
        { user_id: "u3", rating: 4 },
        { user_id: "u4", rating: 5 },
        { user_id: "u5", rating: 4 },
      ],
    });

    expect(summary.rating_count).toBe(5);
    expect(summary.average_rating).toBe(4.4);
    expect(summary.confidence).toBe("low");
    expect(summary.context_note).toMatch(/5 verified player ratings/);
  });

  it("withholds average_rating when fewer than 5 verified ratings exist", () => {
    const summary = computeHuntReputation({
      creatorId: "creator1",
      eligibleUserIds: new Set(["u1", "u2"]),
      completionCount: 2,
      ratings: [
        { user_id: "u1", rating: 5 },
        { user_id: "u2", rating: 5 },
      ],
    });
    expect(summary.average_rating).toBeNull();
    expect(summary.confidence).toBe("insufficient");
  });

  it("is off unless FINDAMINE_REPUTATION_ENABLED=1", () => {
    const prev = process.env.FINDAMINE_REPUTATION_ENABLED;
    delete process.env.FINDAMINE_REPUTATION_ENABLED;
    expect(reputationEnabled()).toBe(false);
    process.env.FINDAMINE_REPUTATION_ENABLED = "1";
    expect(reputationEnabled()).toBe(true);
    if (prev === undefined) delete process.env.FINDAMINE_REPUTATION_ENABLED;
    else process.env.FINDAMINE_REPUTATION_ENABLED = prev;
  });
});
