"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { postJson } from "@/app/login/auth-client";
import AuthShell, { AUTH_INPUT_CLASS, AUTH_LINK_CLASS } from "@/app/login/auth-shell";
import EmailCodeForm from "@/app/login/email-code-form";
import { TurnstileWidget, humanToken, type HumanCheckHandle } from "@/components/bot/turnstile-widget";

const backToSignIn = (
  <p>
    <Link href="/login" className={AUTH_LINK_CLASS}>
      Back to sign in
    </Link>
  </p>
);

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const humanCheck = useRef<HumanCheckHandle>(null);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    // Waits here if the "are you a person" check has not finished. With the
    // check off this answers at once and sends no token.
    const human = await humanToken(humanCheck);
    if (!human.ok) {
      setError(human.message);
      setLoading(false);
      return;
    }

    const result = await postJson(
      "/api/v1/auth/forgot-password",
      { email: email.trim().toLowerCase(), turnstile_token: human.token },
      "We couldn't send the reset link. Please check the address and try again."
    );
    setLoading(false);

    // Only a request the server accepted may show "Check your email".
    if (!result.ok) {
      // A token works once, so the next try needs a new one.
      humanCheck.current?.reset();
      setError(result.error);
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <AuthShell title="Check your email" subtitle="A reset code is on its way" links={backToSignIn}>
        <div className="space-y-4">
          <p className="text-sm text-gray-600 text-center">
            If an account exists for <strong>{email.trim().toLowerCase()}</strong>, we sent a password
            reset email. Enter the code from it below, or tap the link in it. It can take a minute
            to arrive; check your spam folder too.
          </p>
          {/* A correct code signs the person in for recovery; the reset page
              then sets the new password on that session. */}
          <EmailCodeForm email={email} purpose="recovery" onVerified={() => router.push("/reset-password")} />
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset password"
      subtitle={
        <>
          We&apos;ll get you back on the trail <KeyRound aria-hidden="true" className="w-4 h-4 inline text-amber-500" />
        </>
      }
      links={backToSignIn}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-gray-600">
          Enter your email and we&apos;ll send a reset link.
        </p>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={AUTH_INPUT_CLASS}
            placeholder="you@example.com"
          />
        </div>

        <TurnstileWidget ref={humanCheck} action="password_reset" />

        <Button type="submit" block disabled={loading}>
          {loading ? "Sending..." : "Send reset link"}
        </Button>
      </form>
    </AuthShell>
  );
}
