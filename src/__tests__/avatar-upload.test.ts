import { describe, it, expect, vi } from "vitest";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  avatarStoragePath,
  displayAvatarUrl,
  removeReplacedAvatar,
  type AvatarStorage,
  type AvatarCleanupClient,
} from "@/lib/media/avatar-display";
import { fitWithin, jpegName, downscaleImage } from "@/lib/media/downscale-image";
import { uploadAvatar, removeAvatar } from "@/lib/media/avatar-client";
import { parseAvatarUrl, ownAvatarObjectPath } from "@/lib/media/avatar-url";
import { buildObjectPath, SIGNED_URL_SECONDS } from "@/lib/media/upload-policy";
import { canSetAvatar } from "@/app/(app)/dashboard/profile/avatar-editor";
import { PhotoPicker } from "@/components/native/photo-picker";

const USER = "11111111-2222-3333-4444-555555555555";
const OBJ = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const PATH = `${USER}/${OBJ}.jpg`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function storage(result: { data: { signedUrl: string } | null; error: unknown }) {
  const createSignedUrl = vi.fn().mockResolvedValue(result);
  const from = vi.fn().mockReturnValue({ createSignedUrl });
  return { client: { storage: { from } } as AvatarStorage, from, createSignedUrl };
}

describe("upload -> profile contract", () => {
  it("the path the upload route stores is accepted by PUT /auth/profile", () => {
    const path = buildObjectPath(USER, OBJ, "jpg");
    expect(path).toBe(PATH);
    expect(parseAvatarUrl(path, USER)).toEqual({ ok: true, value: PATH });
  });
});

describe("avatarStoragePath", () => {
  it("returns the bucket-relative path for stored paths", () => {
    expect(avatarStoragePath(PATH)).toBe(PATH);
    expect(avatarStoragePath(`avatars/${PATH}`)).toBe(PATH);
  });
  it("returns null for URLs, empty and malformed values", () => {
    expect(avatarStoragePath(null)).toBeNull();
    expect(avatarStoragePath("")).toBeNull();
    expect(avatarStoragePath("https://x.supabase.co/storage/v1/object/public/avatars/a/b.jpg")).toBeNull();
    expect(avatarStoragePath("../etc/passwd")).toBeNull();
    expect(avatarStoragePath(`${USER}/a/b.jpg`)).toBeNull();
  });
});

describe("displayAvatarUrl", () => {
  it("signs a stored path in the avatars bucket", async () => {
    const s = storage({ data: { signedUrl: "https://signed" }, error: null });
    await expect(displayAvatarUrl(s.client, PATH)).resolves.toBe("https://signed");
    expect(s.from).toHaveBeenCalledWith("avatars");
    expect(s.createSignedUrl).toHaveBeenCalledWith(PATH, SIGNED_URL_SECONDS);
  });
  it("returns null (initials) when signing fails or throws", async () => {
    await expect(displayAvatarUrl(storage({ data: null, error: { message: "x" } }).client, PATH)).resolves.toBeNull();
    const throwing = { storage: { from: () => ({ createSignedUrl: () => Promise.reject(new Error("down")) }) } };
    await expect(displayAvatarUrl(throwing as AvatarStorage, PATH)).resolves.toBeNull();
  });
  it("does not touch storage for null, and never passes a stored URL through", async () => {
    const s = storage({ data: { signedUrl: "https://signed" }, error: null });
    await expect(displayAvatarUrl(s.client, null)).resolves.toBeNull();
    await expect(displayAvatarUrl(s.client, "https://cdn/x.jpg")).resolves.toBeNull();
    await expect(
      displayAvatarUrl(s.client, `https://x.supabase.co/storage/v1/object/sign/avatars/${PATH}?token=old`)
    ).resolves.toBeNull();
    expect(s.from).not.toHaveBeenCalled();
  });
});

describe("fitWithin / jpegName", () => {
  it("scales the long side down to max and never upscales", () => {
    expect(fitWithin(4032, 3024, 512)).toEqual({ width: 512, height: 384 });
    expect(fitWithin(3024, 4032, 512)).toEqual({ width: 384, height: 512 });
    expect(fitWithin(200, 100, 512)).toEqual({ width: 200, height: 100 });
    expect(fitWithin(0, 100, 512)).toEqual({ width: 0, height: 0 });
  });
  it("renames to .jpg", () => {
    expect(jpegName("IMG_0001.HEIC")).toBe("IMG_0001.jpg");
    expect(jpegName("")).toBe("photo.jpg");
  });
  it("returns the original file where it can't decode (no DOM)", async () => {
    const f = new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" });
    await expect(downscaleImage(f)).resolves.toBe(f);
  });
});

describe("uploadAvatar", () => {
  const file = new File([new Uint8Array([1])], "me.jpg", { type: "image/jpeg" });

  it("uploads with purpose avatar, then saves the stored path on the profile", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ media: { path: PATH, url: "https://signed" } }, 201))
      .mockResolvedValueOnce(json({ profile: {} }));
    await expect(uploadAvatar(file, fetcher)).resolves.toEqual({ ok: true, url: "https://signed" });

    const [upUrl, upInit] = fetcher.mock.calls[0];
    expect(upUrl).toBe("/api/v1/media/upload");
    const form = upInit.body as FormData;
    expect(form.get("purpose")).toBe("avatar");
    expect(form.get("file")).toBeInstanceOf(File);

    const [putUrl, putInit] = fetcher.mock.calls[1];
    expect(putUrl).toBe("/api/v1/auth/profile");
    expect(putInit.method).toBe("PUT");
    expect(JSON.parse(putInit.body as string)).toEqual({ avatar_url: PATH });
  });

  it("shows the server's message when the upload is refused", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ error: "File too large (max 2MB)" }, 400));
    await expect(uploadAvatar(file, fetcher)).resolves.toEqual({ ok: false, message: "File too large (max 2MB)" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("fails when the profile save is refused", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ media: { path: PATH, url: null } }, 201))
      .mockResolvedValueOnce(json({ error: "nope" }, 400));
    await expect(uploadAvatar(file, fetcher)).resolves.toEqual({ ok: false, message: "nope" });
  });

  it("reports a network failure in plain words", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const result = await uploadAvatar(file, fetcher);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/connection/);
  });
});

describe("removeAvatar", () => {
  it("clears avatar_url", async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ profile: {} }));
    await expect(removeAvatar(fetcher)).resolves.toEqual({ ok: true, url: null });
    expect(JSON.parse(fetcher.mock.calls[0][1].body as string)).toEqual({ avatar_url: null });
  });
});

describe("canSetAvatar", () => {
  it("lets adults and other self-signup roles set a picture, never children", () => {
    expect(canSetAvatar("adult")).toBe(true);
    expect(canSetAvatar("teen")).toBe(true);
    expect(canSetAvatar("researcher")).toBe(true);
    expect(canSetAvatar("child")).toBe(false);
  });
});

describe("PhotoPicker webCapture", () => {
  const render = (props: Record<string, unknown>) =>
    renderToStaticMarkup(createElement(PhotoPicker as unknown as ComponentType<Record<string, unknown>>, { onFile: () => {}, className: "c", ...props }, "Pick"));

  it("keeps the rear-camera hint by default", () => {
    expect(render({})).toContain('capture="environment"');
  });
  it("drops capture so phones offer the photo library", () => {
    const html = render({ webCapture: false });
    expect(html).toContain('type="file"');
    expect(html).not.toContain("capture=");
  });
});

describe("ownAvatarObjectPath", () => {
  it("returns the bucket-relative path only for the user's own folder", () => {
    expect(ownAvatarObjectPath(PATH, USER)).toBe(PATH);
    expect(ownAvatarObjectPath(`avatars/${PATH}`, USER)).toBe(PATH);
    expect(ownAvatarObjectPath(PATH, "someone-else")).toBeNull();
    expect(ownAvatarObjectPath(`https://x.supabase.co/storage/v1/object/public/avatars/${PATH}`, USER)).toBeNull();
    expect(ownAvatarObjectPath(null, USER)).toBeNull();
  });
});

describe("removeReplacedAvatar", () => {
  function cleanup(error: unknown = null) {
    const remove = vi.fn().mockResolvedValue({ error });
    const from = vi.fn().mockReturnValue({ remove });
    return { client: { storage: { from } } as AvatarCleanupClient, from, remove };
  }
  const NEXT = `${USER}/bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee.png`;

  it("removes the previous own object on replace and on clear", async () => {
    const c = cleanup();
    await expect(removeReplacedAvatar(c.client, USER, PATH, NEXT)).resolves.toBe("removed");
    await expect(removeReplacedAvatar(c.client, USER, `avatars/${PATH}`, null)).resolves.toBe("removed");
    expect(c.from).toHaveBeenCalledWith("avatars");
    expect(c.remove).toHaveBeenCalledWith([PATH]);
  });
  it("skips when unchanged, empty, or not the user's own path", async () => {
    const c = cleanup();
    await expect(removeReplacedAvatar(c.client, USER, PATH, `avatars/${PATH}`)).resolves.toBe("skipped");
    await expect(removeReplacedAvatar(c.client, USER, null, NEXT)).resolves.toBe("skipped");
    await expect(removeReplacedAvatar(c.client, "other", PATH, null)).resolves.toBe("skipped");
    await expect(removeReplacedAvatar(c.client, USER, "https://cdn/x.jpg", null)).resolves.toBe("skipped");
    expect(c.remove).not.toHaveBeenCalled();
  });
  it("reports failure without throwing", async () => {
    await expect(removeReplacedAvatar(cleanup({ message: "x" }).client, USER, PATH, null)).resolves.toBe("failed");
    const throwing = { storage: { from: () => ({ remove: () => Promise.reject(new Error("down")) }) } };
    await expect(removeReplacedAvatar(throwing as AvatarCleanupClient, USER, PATH, null)).resolves.toBe("failed");
  });
});
