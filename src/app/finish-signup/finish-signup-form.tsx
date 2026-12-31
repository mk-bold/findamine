"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { postJson } from "@/app/login/auth-client";
import AuthShell from "@/app/login/auth-shell";
import SignOutButton from "@/app/login/sign-out-button";
import { SignupNameFields, SignupRoleFields, useSignupDetails } from "@/components/auth/signup-fields";

const LINK_BUTTON_CLASS =
  "inline-flex min-h-11 items-center font-medium text-brand hover:underline disabled:opacity-50";

interface FinishSignupFormProps {
  /** Where to go afterwards. Already validated as a same-origin path. */
  next: string;
  email: string;
  referralCode: string;
  /** The account was made before this step existed. */
  existingAccount: boolean;
  displayName: string;
  fullName: string;
}

export default function FinishSignupForm({
  next,
  email,
  referralCode,
  existingAccount,
  displayName,
  fullName,
}: FinishSignupFormProps) {
  const details = useSignupDetails({ displayName, fullName });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [codeNotApplied, setCodeNotApplied] = useState(false);
  const router = useRouter();

  function goOn() {
    router.replace(next);
    router.refresh();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const result = await postJson(
      "/api/v1/auth/complete-signup",
      { ...details.payload, referral_code: referralCode || undefined },
      "We couldn't finish setting up your account. Please check your answers and try again."
    );
    if (!result.ok) {
      setLoading(false);
      setError(result.error);
      return;
    }
    if (result.data.referral_applied === false) {
      setCodeNotApplied(true);
      return;
    }
    goOn();
  }

  if (codeNotApplied) {
    return (
      <AuthShell title="You're all set" subtitle="Your account is ready">
        <div className="space-y-4 text-center text-sm">
          <p role="status" className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-amber-800 break-words">
            Invite code <strong>{referralCode}</strong> wasn&apos;t recognized, so it wasn&apos;t applied. Ask your
            friend to check their code.
          </p>
          <Button type="button" block onClick={goOn}>
            Start exploring
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Finish setting up your account"
      subtitle={
        <>
          A few questions before you explore{" "}
          <MapPin aria-hidden="true" className="w-4 h-4 inline text-amber-500" />
        </>
      }
      links={
        existingAccount ? (
          <SignOutButton label="Sign out" className={LINK_BUTTON_CLASS} />
        ) : (
          <CancelSignup />
        )
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-gray-600 break-words">
          {existingAccount && "Please answer these once to keep using your account. "}
          You&apos;re signed in as <strong>{email}</strong>.
        </p>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <SignupNameFields details={details} />
        <SignupRoleFields details={details} />

        <Button type="submit" block disabled={loading || !details.confirmed}>
          {loading ? "Saving..." : "Start exploring"}
        </Button>
      </form>
    </AuthShell>
  );
}

/**
 * Leave without an account. This also removes the sign-in made a moment ago,
 * so nothing about the person is kept.
 */
function CancelSignup() {
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleCancel() {
    setWorking(true);
    setFailed(false);
    const res = await fetch("/api/v1/auth/complete-signup", { method: "DELETE" }).catch(() => null);
    if (res?.ok) {
      // Full navigation so every server component re-renders signed out.
      window.location.assign("/login");
      return;
    }
    setFailed(true);
    setWorking(false);
  }

  return (
    <>
      <button type="button" onClick={handleCancel} disabled={working} className={LINK_BUTTON_CLASS}>
        {working ? "Canceling..." : "Cancel sign-up"}
      </button>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          Couldn&apos;t cancel. Check your connection and try again.
        </p>
      )}
    </>
  );
}
