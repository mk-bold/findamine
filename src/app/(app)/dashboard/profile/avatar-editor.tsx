"use client";

/* eslint-disable @next/next/no-img-element -- short-lived signed URL from private storage */
import { useState, type ReactNode } from "react";
import { Camera } from "lucide-react";
import { PhotoPicker } from "@/components/native/photo-picker";
import { initialsOf } from "@/components/home/home-data";
import { invalidateMe } from "@/lib/hooks/use-me";
import { removeAvatar, uploadAvatar } from "@/lib/media/avatar-client";
import { downscaleImage } from "@/lib/media/downscale-image";
import { UPLOAD_POLICIES } from "@/lib/media/upload-policy";

interface AvatarEditorProps {
  displayName: string | null;
  role: string;
  /** Displayable URL from /auth/me (already signed), or null. */
  avatarUrl: string | null;
  /** The name block shown beside the picture. */
  children: ReactNode;
}

/** Roles that may set a picture (children never upload media: COPPA). */
export function canSetAvatar(role: string): boolean {
  return UPLOAD_POLICIES.avatar.roles.includes(role);
}

const ACTION_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-link hover:text-link-dark hover:underline focus-within:ring-2 focus-within:ring-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50";

/**
 * Profile header picture: the photo (or initials) plus "Add photo" /
 * "Change photo" and "Remove". Who can see it is the "Avatar / Profile
 * Picture" privacy setting; the server enforces that per viewer.
 */
export function AvatarEditor({ displayName, role, avatarUrl, children }: AvatarEditorProps) {
  const [url, setUrl] = useState<string | null>(avatarUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editable = canSetAvatar(role);

  async function handleFile(file: File) {
    setBusy(true);
    setError("");
    const result = await uploadAvatar(await downscaleImage(file));
    if (result.ok) {
      invalidateMe();
      setUrl(result.url);
    } else {
      setError(result.message);
    }
    setBusy(false);
  }

  async function handleRemove() {
    setBusy(true);
    setError("");
    const result = await removeAvatar();
    if (result.ok) {
      invalidateMe();
      setUrl(null);
    } else {
      setError(result.message);
    }
    setBusy(false);
  }

  return (
    <header>
      <div className="flex items-center gap-4">
        <div
          className="flex h-[72px] w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-juniper-tint font-[family-name:var(--font-display)] text-[26px] font-semibold text-juniper"
          aria-busy={busy || undefined}
        >
          {url ? (
            <img
              src={url}
              alt="Your profile picture"
              width={72}
              height={72}
              className="h-full w-full object-cover"
              onError={() => setUrl(null)}
            />
          ) : (
            <span aria-hidden="true">{initialsOf(displayName)}</span>
          )}
        </div>
        <div className="min-w-0">{children}</div>
      </div>
      {editable && (
        <div className="mt-2 flex flex-wrap items-start gap-x-2">
          {/* Web: file picker (library or camera). iOS app: native camera + library. */}
          <PhotoPicker onFile={handleFile} disabled={busy} className={ACTION_CLASS} webCapture={false}>
            <Camera className="h-4 w-4" aria-hidden="true" />
            {busy ? "Saving…" : url ? "Change profile picture" : "Add a profile picture"}
          </PhotoPicker>
          {url && !busy && (
            <button type="button" onClick={() => void handleRemove()} className={`${ACTION_CLASS} text-themed-muted`}>
              Remove
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 text-sm font-medium text-error">
          {error}
        </p>
      )}
    </header>
  );
}
