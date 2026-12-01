"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileText } from "lucide-react";
import { m } from "framer-motion";
import { backdrop, dialog } from "@/lib/motion";
import {
  PRIVACY_PATH,
  TERMS_CHANGE_SUMMARY,
  TERMS_PATH,
  TERMS_REACCEPT_REQUIRED_VERSION,
} from "@/lib/constants/legal";
import { postJson } from "@/app/login/auth-client";
import { useSignOut } from "@/components/layout/sign-out";
import { termsGateApplies } from "@/lib/legal/requirements";

/**
 * Re-acceptance of changed terms (decision D3). A blocking sheet with a short
 * "what changed" list, links, an unticked checkbox and Continue. It cannot be
 * dismissed by tapping outside or pressing Escape.
 *
 * Off while TERMS_REACCEPT_REQUIRED_VERSION is null: it renders nothing and
 * makes no request. Children never see it. Whether this person must accept
 * again is decided by the server (GET /api/v1/legal/accept); a failed check
 * fails open and the sheet shows on a later visit.
 *
 * Settings stays reachable, so someone who does not agree can delete their
 * account there (proposed terms section 18).
 */
export default function TermsUpdateGate({ role }: { role: string }) {
  const required = TERMS_REACCEPT_REQUIRED_VERSION;
  const applies = termsGateApplies(role, required);
  const pathname = usePathname();
  const [needed, setNeeded] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { signOut, signingOut } = useSignOut();
  const titleId = useId();
  const checkboxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!applies) return;
    let cancelled = false;
    fetch("/api/v1/legal/accept", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setNeeded(data?.terms?.reaccept_required === true);
      })
      .catch(() => {
        // Fail open: never trap someone behind a check that could not run.
      });
    return () => {
      cancelled = true;
    };
  }, [applies]);

  const open = applies && needed && pathname !== "/settings";

  useEffect(() => {
    if (open) checkboxRef.current?.focus();
  }, [open]);

  if (!open) return null;

  async function accept() {
    setSaving(true);
    setError("");
    const result = await postJson(
      "/api/v1/legal/accept",
      { document: "terms", accepted: true },
      "We couldn't save your agreement. Please try again."
    );
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNeeded(false);
  }

  return (
    <m.div
      variants={backdrop}
      initial="hidden"
      animate="visible"
      className="fixed inset-0 z-[100] flex items-end justify-center bg-gray-900/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <m.div
        variants={dialog}
        className="max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto rounded-t-2xl border border-themed-border bg-surface p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl sm:p-6"
      >
        <div className="mb-3 flex items-center gap-2">
          <FileText aria-hidden="true" className="h-6 w-6 shrink-0 text-secondary" />
          <h2
            id={titleId}
            className="font-[family-name:var(--font-display)] text-xl font-semibold text-themed-text"
          >
            Our terms have changed
          </h2>
        </div>
        <p className="mb-3 text-base text-themed-muted">
          Please read what changed and agree before you go on.
        </p>
        {TERMS_CHANGE_SUMMARY.length > 0 && (
          <>
            <h3 className="mb-1 text-sm font-semibold text-themed-text">What changed</h3>
            <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-themed-text">
              {TERMS_CHANGE_SUMMARY.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        )}
        <p className="mb-4 text-sm text-themed-muted">
          Read the full{" "}
          <Link href={TERMS_PATH} className="font-medium text-brand hover:underline">
            Terms of Use
          </Link>{" "}
          and{" "}
          <Link href={PRIVACY_PATH} className="font-medium text-brand hover:underline">
            Privacy Policy
          </Link>
          .
        </p>

        <label className="mb-4 flex items-start gap-2.5 text-sm text-themed-text">
          <input
            ref={checkboxRef}
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-brand focus:ring-brand/30"
          />
          <span>I agree to the new Terms of Use and Privacy Policy.</span>
        </label>

        {error && (
          <p role="alert" className="mb-3 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={accept}
          disabled={!agreed || saving}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand px-5 text-base font-semibold text-white transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-themed-border disabled:text-themed-muted"
        >
          {saving ? "Saving..." : "Continue"}
        </button>

        <p className="mt-4 text-center text-xs text-themed-muted">
          Don&apos;t agree? You can{" "}
          <button
            type="button"
            onClick={signOut}
            disabled={signingOut}
            className="font-medium text-brand underline-offset-2 hover:underline"
          >
            sign out
          </button>{" "}
          or{" "}
          <Link href="/settings" className="font-medium text-brand hover:underline">
            delete your account
          </Link>
          .
        </p>
      </m.div>
    </m.div>
  );
}
