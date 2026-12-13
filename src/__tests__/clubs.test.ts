import { describe, expect, it } from "vitest";
import {
  canJoinClub,
  canSendClubMessage,
  canSubmitToGallery,
  clubsEnabled,
  nextGalleryStatus,
} from "@/lib/social/clubs";

describe("clubs & moderated galleries safety rules", () => {
  it("blocks child accounts from open 13+ clubs and allows class/family clubs only with membership", () => {
    expect(canJoinClub({ userRole: "child", clubScope: "open_13_plus" }).allowed).toBe(false);
    expect(canJoinClub({ userRole: "child", clubScope: "class_only", inOrganizersRoster: false }).allowed).toBe(false);
    expect(canJoinClub({ userRole: "child", clubScope: "class_only", inOrganizersRoster: true }).allowed).toBe(true);
    expect(canJoinClub({ userRole: "child", clubScope: "family_only", isFamilyMember: true }).allowed).toBe(true);
    expect(canJoinClub({ userRole: "teen", clubScope: "open_13_plus" }).allowed).toBe(true);
  });

  it("blocks unsolicited adult-to-child messaging", () => {
    expect(
      canSendClubMessage({
        senderRole: "adult",
        recipientRole: "child",
        clubScope: "class_only",
        isParentOfRecipient: false,
        isTeacherOfRecipient: false,
      }).allowed
    ).toBe(false);

    expect(
      canSendClubMessage({
        senderRole: "teacher",
        recipientRole: "child",
        clubScope: "class_only",
        isTeacherOfRecipient: true,
      }).allowed
    ).toBe(true);
  });

  it("blocks child photo submissions to galleries and enforces human review + appeals", () => {
    expect(canSubmitToGallery("child").allowed).toBe(false);
    expect(canSubmitToGallery("adult").allowed).toBe(true);

    expect(nextGalleryStatus("pending_review", "approve", "player", false)).toMatchObject({ ok: false, status: 403 });
    expect(nextGalleryStatus("pending_review", "reject", "teacher", false)).toEqual({ ok: true, status: "rejected" });
    expect(nextGalleryStatus("rejected", "appeal", "player", true)).toEqual({ ok: true, status: "appealed" });
    expect(nextGalleryStatus("approved", "appeal", "player", true)).toMatchObject({ ok: false, status: 400 });
  });

  it("is off unless FINDAMINE_CLUBS_ENABLED=1", () => {
    const prev = process.env.FINDAMINE_CLUBS_ENABLED;
    delete process.env.FINDAMINE_CLUBS_ENABLED;
    expect(clubsEnabled()).toBe(false);
    process.env.FINDAMINE_CLUBS_ENABLED = "1";
    expect(clubsEnabled()).toBe(true);
    if (prev === undefined) delete process.env.FINDAMINE_CLUBS_ENABLED;
    else process.env.FINDAMINE_CLUBS_ENABLED = prev;
  });
});
