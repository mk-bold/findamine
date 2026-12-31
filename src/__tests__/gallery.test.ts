import { describe, expect, it } from "vitest";
import {
  canSubmitToGallery,
  galleryEnabled,
  nextGalleryStatus,
} from "@/lib/social/gallery";

describe("moderated gallery safety rules", () => {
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
    expect(galleryEnabled()).toBe(false);
    process.env.FINDAMINE_CLUBS_ENABLED = "1";
    expect(galleryEnabled()).toBe(true);
    if (prev === undefined) delete process.env.FINDAMINE_CLUBS_ENABLED;
    else process.env.FINDAMINE_CLUBS_ENABLED = prev;
  });
});
