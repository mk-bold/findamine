/**
 * Invite codes for hunt building (migration 104): making, reading and hashing
 * them. Server only. A code is 16 characters from a 32-letter alphabet (80
 * random bits), so a plain SHA-256 is enough: there is nothing to guess from.
 */
import { createHash, randomBytes } from "node:crypto";
import { BUILDER_INVITE_PARAM } from "./builder-rules";

/** No 0/O or 1/I, which people misread. 32 letters, so a byte maps to one without bias. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 16;
const GROUP = 4;
/** Longest input worth reading: a code with separators, and some slack. */
const MAX_INPUT_LENGTH = 64;

export const INVITE_MAX_USES_LIMIT = 500;
export const INVITE_MAX_DAYS = 365;
export const INVITE_DEFAULT_DAYS = 30;
export const INVITE_LABEL_MAX = 80;

/** A new code, as people see it: ABCD-EFGH-JKLM-NPQR. */
export function generateInviteCode(): string {
  const letters = Array.from(randomBytes(CODE_LENGTH), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
  return letters.match(new RegExp(`.{${GROUP}}`, "g"))!.join("-");
}

/** The code's letters, or null when the input can't be a code. Case, spaces and dashes don't matter. */
export function normalizeInviteCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > MAX_INPUT_LENGTH) return null;
  const letters = input.toUpperCase().replace(/[\s-]/g, "");
  if (letters.length !== CODE_LENGTH) return null;
  return Array.from(letters).every((ch) => ALPHABET.includes(ch)) ? letters : null;
}

/** What the database stores. */
export function hashInviteCode(normalized: string): string {
  return createHash("sha256").update(normalized).digest("hex");
}

export type InviteStatus = "active" | "expired" | "used_up" | "revoked";

export function inviteStatus(
  invite: { revoked_at: string | null; expires_at: string; use_count: number; max_uses: number },
  now: number = Date.now()
): InviteStatus {
  if (invite.revoked_at) return "revoked";
  if (Date.parse(invite.expires_at) <= now) return "expired";
  if (invite.use_count >= invite.max_uses) return "used_up";
  return "active";
}

/** Where an invite link points. The page fills the code in; the person still has to submit it. */
export function invitePath(code: string): string {
  return `/dashboard/hunts/new?${BUILDER_INVITE_PARAM}=${encodeURIComponent(code)}`;
}
