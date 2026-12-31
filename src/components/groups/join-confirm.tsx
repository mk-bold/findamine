"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/app/login/auth-client";
import { Button, ButtonLink } from "@/components/ui/button";
import { invitePath } from "@/lib/groups/invite-rules";

/**
 * The only thing that joins: the preview (`children`) with a button that agrees
 * to the sharing notice in it and posts the join. Swaps itself for the outcome once in.
 */
export function JoinConfirm({
  code,
  groupName,
  sharingVersion,
  children,
}: {
  code: string;
  groupName: string;
  /** The version of the notice in `children`, from the same render, so it is what the person read. */
  sharingVersion: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "joining" | "joined">("idle");
  const [error, setError] = useState("");
  const joinedHeading = useRef<HTMLHeadingElement>(null);

  // The button that had focus is gone, so move focus to the news.
  useEffect(() => {
    if (status === "joined") joinedHeading.current?.focus();
  }, [status]);

  async function join() {
    setError("");
    setStatus("joining");
    const result = await postJson(
      `/api/v1/groups/invites/${code}/join`,
      { sharing_version: sharingVersion },
      "We couldn't add you to the group. Please try again."
    );
    if (result.ok) {
      setStatus("joined");
      return;
    }
    setStatus("idle");
    // The session ended while the preview was open.
    if (result.status === 401) {
      router.push(`/login?next=${encodeURIComponent(invitePath(code))}`);
      return;
    }
    setError(result.error);
  }

  if (status === "joined") {
    return (
      <div className="space-y-4 text-center">
        <h2
          ref={joinedHeading}
          tabIndex={-1}
          className="font-[family-name:var(--font-display)] text-xl font-bold text-gray-900 outline-none [overflow-wrap:anywhere]"
        >
          You&apos;re in {groupName}
        </h2>
        <p className="text-sm text-gray-600">Welcome to the group.</p>
        <ButtonLink href="/dashboard" block>
          Go to Home
        </ButtonLink>
      </div>
    );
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
        <Button block onClick={join} disabled={status === "joining"}>
          {status === "joining" ? "Joining..." : "Agree and join"}
        </Button>
        <ButtonLink href="/dashboard" variant="secondary" block>
          Not now
        </ButtonLink>
      </div>
    </div>
  );
}
