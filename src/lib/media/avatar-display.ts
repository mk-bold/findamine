/**
 * Turning a stored users.avatar_url into something an <img> can show.
 *
 * The avatars bucket is private (migration 077), so the profile stores the
 * durable object path (`<users.id>/<id>.<ext>`, optionally prefixed with
 * `avatars/`) and the API swaps it for a short-lived signed URL when it sends
 * the profile out. A stored full URL (none exist today) is passed through.
 *
 * Sign only AFTER privacy filtering: a hidden avatar is already null by then,
 * so no signed URL is ever minted for a viewer who may not see it.
 */
import { SIGNED_URL_SECONDS } from "./upload-policy";

const AVATAR_BUCKET = "avatars";

/** The bucket-relative object path for a stored bare path, else null. */
export function avatarStoragePath(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("://")) return null;
  const path = trimmed.startsWith(`${AVATAR_BUCKET}/`) ? trimmed.slice(AVATAR_BUCKET.length + 1) : trimmed;
  return /^[A-Za-z0-9-]+\/[A-Za-z0-9-]+\.[a-z0-9]{1,5}$/.test(path) ? path : null;
}

/** The slice of a Supabase client this needs (kept narrow for tests). */
export interface AvatarStorage {
  storage: {
    from(bucket: string): {
      createSignedUrl(
        path: string,
        expiresIn: number
      ): PromiseLike<{ data: { signedUrl: string } | null; error: unknown }>;
    };
  };
}

/**
 * A displayable URL for a stored avatar value: a signed URL for a stored
 * path, the value itself for a stored URL, null when there is none or the
 * signing fails (the UI then falls back to initials).
 */
export async function displayAvatarUrl(
  client: AvatarStorage,
  value: string | null | undefined
): Promise<string | null> {
  if (typeof value !== "string" || !value.trim()) return null;
  const path = avatarStoragePath(value);
  if (!path) return value.includes("://") ? value : null;
  try {
    const { data, error } = await client.storage.from(AVATAR_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
    return !error && data?.signedUrl ? data.signedUrl : null;
  } catch {
    return null;
  }
}
