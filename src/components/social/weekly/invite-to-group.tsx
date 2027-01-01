"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { postJson } from "@/app/login/auth-client";
import { Button } from "@/components/ui/button";

const FAILED = "We couldn't make an invite link. Please try again.";

/** The newest link that works, or a new one: a group can only have a few at a time. */
async function inviteUrl(groupId: string): Promise<{ url: string } | { error: string }> {
  const path = `/api/v1/groups/${groupId}/invites`;
  try {
    const res = await fetch(path, { cache: "no-store" });
    const existing = res.ok ? ((await res.json()).invites as { url: string }[])[0] : undefined;
    if (existing) return { url: existing.url };
  } catch {
    // Fall through: making one reports what is wrong.
  }
  const made = await postJson(path, {}, FAILED);
  if (!made.ok) return { error: made.error };
  return { url: (made.data.invite as { url: string }).url };
}

/** Shares an invite link to the group, or copies it where there is no share sheet. */
export function InviteToGroup({ groupId, variant = "primary" }: { groupId: string; variant?: "primary" | "secondary" }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  /** Shown to copy by hand when the browser can neither share nor copy. */
  const [link, setLink] = useState("");

  async function invite() {
    setBusy(true);
    setNotice("");
    setLink("");
    const result = await inviteUrl(groupId);
    setBusy(false);
    if ("error" in result) {
      setNotice(result.error);
      return;
    }
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Join my group on Findamine", url: result.url });
        return;
      } catch (err) {
        // Closing the share sheet is a choice, not a failure.
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(result.url);
      setNotice("Invite link copied.");
    } catch {
      setNotice("Copy this link to invite someone:");
      setLink(result.url);
    }
  }

  return (
    <div className="flex max-w-full flex-col items-center gap-2">
      <Button variant={variant} onClick={invite} disabled={busy}>
        <UserPlus className="h-5 w-5" aria-hidden="true" />
        {busy ? "Getting a link..." : "Invite someone"}
      </Button>
      <p role="status" className="text-sm text-themed-text empty:hidden">
        {notice}
      </p>
      {link && <p className="select-all text-sm text-themed-text [overflow-wrap:anywhere]">{link}</p>}
    </div>
  );
}
