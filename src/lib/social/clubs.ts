/**
 * Safety, age-gating, and human-moderation rules for persistent clubs and
 * moderated galleries.
 *
 * Off by default (`FINDAMINE_CLUBS_ENABLED=1`).
 * Enforces:
 * - Age-specific club access: child accounts may only join class/family clubs,
 *   never open public clubs.
 * - No unsolicited adult-to-child messaging.
 * - Human-in-the-loop gallery review: submissions start in `pending_review`
 *   (automated moderation is an aid, never auto-publishes), and child accounts
 *   cannot submit photos to public galleries.
 */

export const CLUB_SCOPES = ["class_only", "family_only", "open_13_plus"] as const;
export type ClubScope = (typeof CLUB_SCOPES)[number];

export const GALLERY_STATUSES = ["pending_review", "approved", "rejected", "appealed"] as const;
export type GalleryStatus = (typeof GALLERY_STATUSES)[number];

export function clubsEnabled(): boolean {
  return process.env.FINDAMINE_CLUBS_ENABLED === "1";
}

export function canJoinClub(input: {
  userRole: string;
  clubScope: ClubScope;
  inOrganizersRoster?: boolean;
  isFamilyMember?: boolean;
}): { allowed: true } | { allowed: false; reason: string } {
  if (input.clubScope === "open_13_plus") {
    if (input.userRole === "child") {
      return { allowed: false, reason: "Open clubs are for ages 13 and older." };
    }
    return { allowed: true };
  }
  if (input.clubScope === "class_only") {
    if (input.inOrganizersRoster || input.userRole === "teacher" || input.userRole === "admin") {
      return { allowed: true };
    }
    return { allowed: false, reason: "This club is only open to students in the organizer's class." };
  }
  if (input.clubScope === "family_only") {
    if (input.isFamilyMember || input.userRole === "admin") {
      return { allowed: true };
    }
    return { allowed: false, reason: "This club is for invited family members only." };
  }
  return { allowed: false, reason: "Unknown club scope." };
}

/**
 * Prevents unsolicited adult-to-child direct messaging inside clubs.
 * Only a verified parent/guardian or the child's rostered teacher (or admin)
 * may message a child account, and never in an open club.
 */
export function canSendClubMessage(input: {
  senderRole: string;
  recipientRole?: string | null;
  clubScope: ClubScope;
  isParentOfRecipient?: boolean;
  isTeacherOfRecipient?: boolean;
}): { allowed: true } | { allowed: false; reason: string } {
  if (input.recipientRole === "child") {
    if (input.clubScope === "open_13_plus") {
      return { allowed: false, reason: "Messaging child accounts in open clubs is not allowed." };
    }
    const adultSender = !["child", "teen"].includes(input.senderRole);
    if (adultSender && !input.isParentOfRecipient && !input.isTeacherOfRecipient && input.senderRole !== "admin") {
      return { allowed: false, reason: "Adults cannot message child accounts they do not supervise." };
    }
  }
  return { allowed: true };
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
