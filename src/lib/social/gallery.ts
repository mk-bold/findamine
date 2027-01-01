/**
 * Safety and human-moderation rules for moderated galleries.
 *
 * Off by default (`FINDAMINE_CLUBS_ENABLED=1`; the flag and the
 * /api/v1/clubs/gallery path keep the name they shipped with).
 * Human-in-the-loop review: submissions start in `pending_review` (automated
 * moderation is an aid, never auto-publishes), and child accounts cannot
 * submit photos to public galleries.
 *
 * Lasting groups of players are a separate feature: src/lib/groups.
 */

export const GALLERY_STATUSES = ["pending_review", "approved", "rejected", "appealed"] as const;
export type GalleryStatus = (typeof GALLERY_STATUSES)[number];

export function galleryEnabled(): boolean {
  return process.env.FINDAMINE_CLUBS_ENABLED === "1";
}

export function canSubmitToGallery(userRole: string): { allowed: true } | { allowed: false; reason: string } {
  if (userRole === "child") {
    return { allowed: false, reason: "Child accounts keep photos on their device only." };
  }
  return { allowed: true };
}

export function nextGalleryStatus(
  current: GalleryStatus,
  action: "approve" | "reject" | "appeal",
  actorRole: string,
  isSubmitter: boolean
): { ok: true; status: GalleryStatus } | { ok: false; status: number; error: string } {
  const isModerator = actorRole === "admin" || actorRole === "teacher";
  if (action === "approve" || action === "reject") {
    if (!isModerator) return { ok: false, status: 403, error: "Only moderators can review gallery items." };
    return { ok: true, status: action === "approve" ? "approved" : "rejected" };
  }
  if (action === "appeal") {
    if (!isSubmitter) return { ok: false, status: 403, error: "Only the submitter can appeal a decision." };
    if (current !== "rejected") return { ok: false, status: 400, error: "Only rejected items can be appealed." };
    return { ok: true, status: "appealed" };
  }
  return { ok: false, status: 400, error: "Unknown gallery action." };
}
