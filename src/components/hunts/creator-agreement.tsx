"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { postJson } from "@/app/login/auth-client";
import { CREATOR_GUIDELINES_PATH, TERMS_PATH } from "@/lib/constants/legal";
import { CREATOR_AGREEMENT_POINTS } from "@/lib/legal/requirements";

/**
 * The one-time creator agreement (plan 7.1), shown the first time someone
 * starts a hunt. Until it is accepted, it takes the place of the new-hunt form.
 * The server records it (POST /api/v1/legal/accept) and POST /api/v1/hunts
 * refuses to create a hunt without it, so skipping this screen does not help.
 * After this, the publish checklist carries the ongoing duty.
 */
export default function CreatorAgreementGate({
  required,
  children,
}: {
  /** True when the server found no acceptance at the current version. */
  required: boolean;
  children: ReactNode;
}) {
  const [accepted, setAccepted] = useState(false);
  if (!required || accepted) return <>{children}</>;
  return (
    <main className="mx-auto max-w-2xl px-4 py-4">
      <CreatorAgreement onAccepted={() => setAccepted(true)} />
    </main>
  );
}

export function CreatorAgreement({ onAccepted }: { onAccepted: () => void }) {
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  async function accept() {
    setSaving(true);
    setError("");
    const result = await postJson(
      "/api/v1/legal/accept",
      { document: "creator_agreement", accepted: true },
      "We couldn't save your agreement. Please try again."
    );
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onAccepted();
  }

  return (
    <section
      aria-labelledby={titleId}
      className="w-full rounded-2xl border border-themed-border bg-surface p-5 shadow-sm sm:p-6"
    >
      <div className="mb-3 flex items-center gap-2">
        <ClipboardCheck aria-hidden="true" className="h-6 w-6 shrink-0 text-secondary" />
        <h1
          id={titleId}
          ref={headingRef}
          tabIndex={-1}
          className="font-[family-name:var(--font-display)] text-xl font-semibold text-themed-text outline-none"
        >
          Before you build your first hunt
        </h1>
      </div>
      <p className="mb-3 text-base text-themed-muted">
        You decide where other people will go. Players, including children and teens, will trust
        that your stops are safe to reach. As a hunt creator, you agree that:
      </p>
      <ul className="mb-4 list-disc space-y-2 pl-5 text-sm text-themed-text">
        {CREATOR_AGREEMENT_POINTS.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <p className="mb-4 text-sm text-themed-muted">
        The{" "}
        <Link href={CREATOR_GUIDELINES_PATH} className="font-medium text-brand hover:underline">
          Creator Guidelines
        </Link>{" "}
        explain these rules in more detail. The{" "}
        <Link href={TERMS_PATH} className="font-medium text-brand hover:underline">
          Terms of Use
        </Link>{" "}
        also apply to every hunt you make.
      </p>

      <label className="mb-4 flex items-start gap-2.5 text-sm text-themed-text">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-brand focus:ring-brand/30"
        />
        <span>I agree to follow these rules, the Creator Guidelines and the Terms of Use.</span>
      </label>

      {error && (
        <p role="alert" className="mb-3 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row-reverse">
        <Button block onClick={accept} disabled={!agreed || saving}>
          {saving ? "Saving..." : "Continue"}
        </Button>
        <ButtonLink href="/dashboard/hunts" variant="secondary" block>
          Not now
        </ButtonLink>
      </div>
    </section>
  );
}
