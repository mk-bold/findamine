/**
 * Client side of setting and removing a profile picture:
 * POST /api/v1/media/upload (purpose "avatar") stores the image in the
 * private avatars bucket, then PUT /api/v1/auth/profile points avatar_url at
 * the stored object path (the only form parseAvatarUrl accepts besides a
 * storage URL). The upload response's signed URL is used for the preview.
 */

export type AvatarResult = { ok: true; url: string | null } | { ok: false; message: string };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const NETWORK_ERROR = "Couldn't reach the server. Check your connection and try again.";

async function errorOf(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
  if (typeof body?.error === "string" && body.error) return body.error;
  if (typeof body?.message === "string" && body.message) return body.message;
  return fallback;
}

async function saveAvatarField(fetcher: FetchLike, value: string | null): Promise<Response> {
  return fetcher("/api/v1/auth/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ avatar_url: value }),
  });
}

export async function uploadAvatar(file: File, fetcher: FetchLike = fetch): Promise<AvatarResult> {
  try {
    const form = new FormData();
    form.append("file", file);
    form.append("purpose", "avatar");
    const up = await fetcher("/api/v1/media/upload", { method: "POST", body: form });
    if (!up.ok) return { ok: false, message: await errorOf(up, "Couldn't upload that picture. Try again.") };
    const media = ((await up.json().catch(() => null)) as { media?: { path?: unknown; url?: unknown } } | null)?.media;
    if (typeof media?.path !== "string" || !media.path) {
      return { ok: false, message: "Couldn't upload that picture. Try again." };
    }
    const saved = await saveAvatarField(fetcher, media.path);
    if (!saved.ok) return { ok: false, message: await errorOf(saved, "Couldn't save your picture. Try again.") };
    return { ok: true, url: typeof media.url === "string" ? media.url : null };
  } catch {
    return { ok: false, message: NETWORK_ERROR };
  }
}

export async function removeAvatar(fetcher: FetchLike = fetch): Promise<AvatarResult> {
  try {
    const res = await saveAvatarField(fetcher, null);
    if (!res.ok) return { ok: false, message: await errorOf(res, "Couldn't remove your picture. Try again.") };
    return { ok: true, url: null };
  } catch {
    return { ok: false, message: NETWORK_ERROR };
  }
}
