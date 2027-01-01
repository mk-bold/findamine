/**
 * Turning a stored users.avatar_url into something an <img> can show.
 *
 * The avatars bucket is private (migration 077), so the profile stores the
 * durable object path (`<users.id>/<id>.<ext>`, optionally prefixed with
 * `avatars/`) and the API swaps it for a short-lived signed URL when it sends
 * the profile out. A stored full URL (none exist; PUT /auth/profile refuses
 * them) is never passed through: it could be unsigned or a stale signature.
 *
 * Sign only AFTER privacy filtering: a hidden avatar is already null by then,
 * so no signed URL is ever minted for a viewer who may not see it.
 */
import { SIGNED_URL_SECONDS } from "./upload-policy";
import { ownAvatarObjectPath } from "./avatar-url";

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
 * path; null for no value, a legacy stored URL, or a failed signing (the UI
 * then falls back to initials).
 */
export async function displayAvatarUrl(
  client: AvatarStorage,
  value: string | null | undefined
): Promise<string | null> {
  if (typeof value !== "string" || !value.trim()) return null;
  const path = avatarStoragePath(value);
  if (!path) return null;
  try {
    const { data, error } = await client.storage.from(AVATAR_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
    return !error && data?.signedUrl ? data.signedUrl : null;
  } catch {
    return null;
  }
}

/** The slice of a Supabase client the batch needs (kept narrow for tests). */
export interface AvatarBatchStorage {
  storage: {
    from(bucket: string): {
      createSignedUrls(
        paths: string[],
        expiresIn: number
      ): PromiseLike<{ data: { path: string | null; signedUrl: string }[] | null; error: unknown }>;
    };
  };
}

/**
 * displayAvatarUrl for a whole list in one request, keyed by the stored
 * value. A value that can't be shown is absent; never throws.
 */
export async function displayAvatarUrls(
  client: AvatarBatchStorage,
  values: readonly (string | null)[]
): Promise<Map<string, string>> {
  const paths = new Map(
    values.flatMap((value): [string, string][] => {
      const path = avatarStoragePath(value);
      return value && path ? [[value, path]] : [];
    })
  );
  if (paths.size === 0) return new Map();
  try {
    const { data } = await client.storage
      .from(AVATAR_BUCKET)
      .createSignedUrls([...new Set(paths.values())], SIGNED_URL_SECONDS);
    const signed = new Map((data ?? []).map((row) => [row.path, row.signedUrl]));
    return new Map(
      [...paths].flatMap(([value, path]): [string, string][] => {
        const url = signed.get(path);
        return url ? [[value, url]] : [];
      })
    );
  } catch {
    return new Map();
  }
}

/** The slice of a Supabase client the cleanup needs (kept narrow for tests). */
export interface AvatarCleanupClient {
  storage: {
    from(bucket: string): {
      remove(paths: string[]): PromiseLike<{ error: unknown }>;
    };
  };
}

export type AvatarCleanupResult = "skipped" | "removed" | "failed";

/**
 * After avatar_url changes or is cleared, delete the previous object so a
 * removed or replaced photo is not kept. Deletes only when the previous value
 * is a path in this user's own avatars folder and differs from the new one.
 * Never throws: the profile update has already succeeded.
 */
export async function removeReplacedAvatar(
  client: AvatarCleanupClient,
  userId: string,
  previous: unknown,
  next: string | null
): Promise<AvatarCleanupResult> {
  const oldPath = ownAvatarObjectPath(previous, userId);
  if (!oldPath) return "skipped";
  if (next !== null && ownAvatarObjectPath(next, userId) === oldPath) return "skipped";
  try {
    const { error } = await client.storage.from(AVATAR_BUCKET).remove([oldPath]);
    return error ? "failed" : "removed";
  } catch {
    return "failed";
  }
}
