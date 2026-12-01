/**
 * What PUT /api/v1/auth/profile accepts as avatar_url.
 *
 * An avatar is uploaded through POST /api/v1/media/upload (purpose "avatar"),
 * which stores it at `<users.id>/<id>.<ext>` in the private avatars bucket.
 * The profile may point only at such an object in the caller's own folder,
 * as the bare storage path (optionally prefixed `avatars/`). URLs of any kind
 * are refused: a public URL would bypass the private bucket, a signed URL
 * goes stale, and anything else (another person's avatar, an outside tracker
 * image, a javascript: URL) must never be rendered for other players. The
 * API signs the stored path per viewer (src/lib/media/avatar-display.ts).
 *
 * Pure: no I/O, unit tested directly.
 */

const AVATAR_BUCKET = "avatars";
const OBJECT_NAME_RE = /^[A-Za-z0-9-]{1,64}\.(?:jpg|jpeg|png|webp|gif)$/;

export type AvatarUrlResult = { ok: true; value: string | null } | { ok: false; message: string };

const REFUSED: AvatarUrlResult = {
  ok: false,
  message: "Upload a picture with the avatar uploader instead of linking one.",
};

/**
 * The bucket-relative path (`<userId>/<object>`) when `value` is a stored
 * path to an object in this user's own avatars folder; null otherwise.
 * Used both to validate a new value and to decide whether a previous value
 * is safe to delete from storage.
 */
export function ownAvatarObjectPath(value: unknown, userId: string): string | null {
  if (typeof value !== "string" || !userId || value.length > 2048) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes(":")) return null;
  const path = trimmed.startsWith(`${AVATAR_BUCKET}/`) ? trimmed.slice(AVATAR_BUCKET.length + 1) : trimmed;
  const [folder, name, ...rest] = path.split("/");
  return rest.length === 0 && folder === userId && !!name && OBJECT_NAME_RE.test(name) ? path : null;
}

export function parseAvatarUrl(value: unknown, userId: string): AvatarUrlResult {
  if (value === null || value === "") return { ok: true, value: null };
  if (typeof value !== "string") return REFUSED;
  return ownAvatarObjectPath(value, userId) ? { ok: true, value: value.trim() } : REFUSED;
}
