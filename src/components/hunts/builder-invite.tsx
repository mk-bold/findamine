"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { postJson } from "@/app/login/auth-client";
import { CONTACT_EMAIL } from "@/lib/constants/legal";
import type { BuilderAccessReason } from "@/lib/hunts/builder-rules";

type NoAccessReason = Exclude<BuilderAccessReason, "staff" | "granted">;

const COPY: Record<NoAccessReason, { title: string; body: string }> = {
  no_grant: {
    title: "Hunt building is invite-only",
    body: "We're opening it up a few people at a time. If you have an invite code, enter it here. You can play every hunt without one.",
  },
  revoked: {
    title: "Your hunt building access is off",
    body: "You can still view, unpublish and delete the hunts you made, and published hunts stay playable.",
  },
  ineligible: {
    title: "Hunt building is for adults",
    body: "This account can't build hunts, but there are plenty to play.",
  },
  unavailable: {
    title: "We couldn't check your access",
    body: "Something went wrong on our side. Reload the page in a moment.",
  },
};

/**
 * Stands in for the hunt builder when someone doesn't have access. A link can
 * fill the code in, but the person always presses the button themselves.
 */
export default function BuilderInvite({ reason, initialCode = "" }: { reason: NoAccessReason; initialCode?: string }) {
  const titleId = useId();
  const { title, body } = COPY[reason];
  return (
    <section
      aria-labelledby={titleId}
      className="w-full rounded-card border border-themed-border bg-surface p-5 sm:p-6"
    >
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-light text-brand-dark" aria-hidden="true">
        <KeyRound className="h-6 w-6" />
      </span>
      <h1 id={titleId} className="m-0 font-[family-name:var(--font-display)] text-2xl font-semibold leading-tight text-themed-text">
        {title}
      </h1>
      <p className="mb-5 mt-2 text-base text-themed-muted">{body}</p>

      {reason === "no_grant" && <InviteCodeForm initialCode={initialCode} />}
      {reason === "revoked" && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/dashboard/hunts">My Hunts</ButtonLink>
          <ButtonLink href={`mailto:${CONTACT_EMAIL}`} variant="secondary">Ask about access</ButtonLink>
        </div>
      )}
      {reason === "ineligible" && <ButtonLink href="/browse">Explore hunts</ButtonLink>}
    </section>
  );
}

function InviteCodeForm({ initialCode }: { initialCode: string }) {
  const router = useRouter();
  const inputId = useId();
  const errorId = useId();
  const [code, setCode] = useState(initialCode);
  const [sending, setSending] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!code.trim()) {
      setError("Enter your invite code.");
      return;
    }
    setSending(true);
    setError("");
    const result = await postJson(
      "/api/v1/hunt-builder/redeem",
      { code },
      "We couldn't check that code. Please try again."
    );
    setSending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setAccepted(true);
    // Drops the code from the address bar, then reloads the page and the tabs with access.
    router.replace("/dashboard/hunts/new");
    router.refresh();
  }

  if (accepted) {
    return (
      <p role="status" className="m-0 text-base font-semibold text-themed-text">
        You&apos;re in. Opening the hunt builder...
      </p>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor={inputId} className="mb-1.5 block text-sm font-semibold text-themed-text">
        Invite code
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id={inputId}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={64}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="min-h-12 w-full rounded-[14px] border border-themed-border bg-surface px-4 font-mono text-base uppercase tracking-wider text-themed-text focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        />
        <Button type="submit" disabled={sending} className="shrink-0">
          {sending ? "Checking..." : "Use code"}
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="mb-0 mt-3 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
