"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/app/login/auth-client";
import { Button, ButtonLink } from "@/components/ui/button";
import { invitePath } from "@/lib/groups/invite-rules";

/**
 * The only thing that joins: the preview (`children`) with a button that agrees
 * to the sharing notice in it and posts the join, then opens the group.
 */
export function JoinConfirm({
  code,
  sharingVersion,
  children,
}: {
  code: string;
  /** The version of the notice in `children`, from the same render, so it is what the person read. */
  sharingVersion: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");

  async function join() {
    setError("");
    setJoining(true);
    const result = await postJson(
      `/api/v1/groups/invites/${code}/join`,
      { sharing_version: sharingVersion },
      "We couldn't add you to the group. Please try again."
    );
    if (result.ok) {
      // Still "joining" until the group is on screen. Replaced, so Back doesn't return to a used invite.
      const { id } = result.data.group as { id: string };
      router.replace(`/groups/${id}?joined=1`);
      return;
    }
    setJoining(false);
    // The session ended while the preview was open.
    if (result.status === 401) {
      router.push(`/login?next=${encodeURIComponent(invitePath(code))}`);
      return;
    }
    setError(result.error);
  }

  return (
    <div className="space-y-4">
      {children}
      {error && (
        <p role="alert" className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-3">
        <Button block onClick={join} disabled={joining}>
          {joining ? "Joining..." : "Agree and join"}
        </Button>
        <ButtonLink href="/dashboard" variant="secondary" block>
          Not now
        </ButtonLink>
      </div>
    </div>
  );
}
