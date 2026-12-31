"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NETWORK_ERROR_MESSAGE, describeSignInError, postJson } from "./auth-client";
import AuthShell, { AUTH_INPUT_CLASS, AUTH_LINK_CLASS } from "./auth-shell";
import EmailCodeForm from "./email-code-form";
import TotpChallenge from "./totp-challenge";
import OAuthButtons from "@/components/auth/oauth-buttons";
import { TurnstileWidget, humanToken, type HumanCheckHandle } from "@/components/bot/turnstile-widget";

export type LoginNotice =
  | "confirmed"
  | "link_invalid"
  | "signin_link_invalid"
  | "callback_failed"
  | "social_signup_closed"
  | "social_email_unverified"
  | "social_email_in_use"
  | null;

/** How long before "Send a new code" can be pressed again. */
const NEW_CODE_WAIT_SECONDS = 30;

/** The code box EmailCodeForm renders for purpose "email". */
const CODE_INPUT_ID = "email-code-email";

type ResendState = "idle" | "sending" | "sent";

interface LoginFormProps {
  /** Where to go after signing in. Already validated as a same-origin path. */
  next: string;
  notice: LoginNotice;
  /** Offer "Email me a sign-in code". Off unless the server setting is on. */
  emailSignIn?: boolean;
  /** Prompt for an authenticator code when an enrolled user signs in. */
  totpEnabled?: boolean;
  /** True when redirected from an app route that needs AAL2. */
  mfaRequired?: boolean;
}

export default function LoginForm({
  next,
  notice,
  emailSignIn = false,
  totpEnabled = false,
  mfaRequired = false,
}: LoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [resendState, setResendState] = useState<ResendState>("idle");
  const [resendError, setResendError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showCode, setShowCode] = useState(false);
  // The "are you a person" check for the resend button only. It is on the
  // page only while that button is, so signing in loads nothing extra.
  const humanCheck = useRef<HumanCheckHandle>(null);
  // Sign in with an emailed code. Its "are you a person" check goes on the
  // page only once the person asks for a code, for the same reason.
  const [codeAsked, setCodeAsked] = useState(false);
  const [codeSending, setCodeSending] = useState(false);
  const [codeSentTo, setCodeSentTo] = useState("");
  const [codeError, setCodeError] = useState("");
  const [newCodeWait, setNewCodeWait] = useState(0);
  /** Read out after "Send a new code", since the button itself goes quiet. */
  const [codeNotice, setCodeNotice] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const codeCheck = useRef<HumanCheckHandle>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const registerHref = next === "/dashboard" ? "/register" : `/register?next=${encodeURIComponent(next)}`;

  async function finishSignIn(supabase: ReturnType<typeof createSupabaseBrowserClient>) {
    if (totpEnabled) {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel().catch(() => ({ data: null }));
      if (aal?.currentLevel === "aal1" && aal?.nextLevel === "aal2") {
        setNeedsTotp(true);
        setLoading(false);
        return;
      }
    }
    router.push(next);
    router.refresh();
  }

  useEffect(() => {
    if (!totpEnabled || !mfaRequired) return;
    let cancelled = false;
    const supabase = createSupabaseBrowserClient();
    supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .then(({ data: aal }) => {
        if (!cancelled && aal?.currentLevel === "aal1" && aal?.nextLevel === "aal2") {
          setNeedsTotp(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [totpEnabled, mfaRequired]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setUnconfirmed(false);
    setResendState("idle");
    setResendError("");
    setLoading(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) {
        // Supabase checks the password before confirmation, so this code only
        // appears for the right password on an unconfirmed account.
        if (error.code === "email_not_confirmed") {
          setUnconfirmed(true);
          setError("Please confirm your email first. Check your inbox for the link we sent.");
        } else {
          setError(describeSignInError(error));
        }
        setLoading(false);
        return;
      }
    } catch {
      setError(NETWORK_ERROR_MESSAGE);
      setLoading(false);
      return;
    }

    await finishSignIn(createSupabaseBrowserClient());
  }

  useEffect(() => {
    if (newCodeWait <= 0) return;
    const timer = window.setTimeout(() => setNewCodeWait((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [newCodeWait]);

  async function handleEmailCode() {
    const address = email.trim().toLowerCase();
    setError("");
    setUnconfirmed(false);
    setCodeError("");
    setCodeNotice("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setCodeError("Enter your email address above first.");
      emailInput.current?.focus();
      return;
    }
    // Put the check on the page before asking it for a token.
    flushSync(() => {
      setCodeAsked(true);
      setCodeSending(true);
    });
    const human = await humanToken(codeCheck);
    if (!human.ok) {
      setCodeSending(false);
      setCodeError(human.message);
      return;
    }
    const result = await postJson(
      "/api/v1/auth/email-sign-in",
      { email: address, next, turnstile_token: human.token },
      "We couldn't send the code. Please try again."
    );
    // A token works once, so the next send needs a new one.
    codeCheck.current?.reset();
    setCodeSending(false);
    if (!result.ok) {
      setCodeError(result.error);
      return;
    }
    const resent = codeSentTo !== "";
    setCodeSentTo(address);
    setNewCodeWait(NEW_CODE_WAIT_SECONDS);
    if (resent) {
      // The button that was pressed is now disabled, so put the person back in
      // the code box and say what happened.
      setCodeNotice("We sent a new code. Use the one in the newest email.");
      document.getElementById(CODE_INPUT_ID)?.focus();
    }
  }

  function backToPassword() {
    flushSync(() => {
      setCodeSentTo("");
      setCodeError("");
      setCodeNotice("");
    });
    emailInput.current?.focus();
  }

  async function handleResend() {
    const address = email.trim().toLowerCase();
    setResendError("");
    if (!address) {
      setResendError("Enter your email address above first.");
      return;
    }
    setResendState("sending");
    const human = await humanToken(humanCheck);
    if (!human.ok) {
      setResendState("idle");
      setResendError(human.message);
      return;
    }
    const result = await postJson(
      "/api/v1/auth/resend-verification",
      { email: address, turnstile_token: human.token },
      "We couldn't send the email. Please try again."
    );
    if (!result.ok) {
      // A token works once, so the next try needs a new one.
      humanCheck.current?.reset();
      setResendState("idle");
      setResendError(result.error);
      return;
    }
    setResendState("sent");
  }

  const resendControl =
    resendState === "sent" ? (
      <span className="font-medium">
        If this account still needs confirming, a new link and code are on their way. Check your spam folder too.
      </span>
    ) : (
      <>
        <button
          type="button"
          onClick={handleResend}
          disabled={resendState === "sending"}
          className="font-medium underline hover:no-underline disabled:opacity-50"
        >
          {resendState === "sending" ? "Sending..." : "Resend confirmation email"}
        </button>
        {resendError && <span className="mt-1 block">{resendError}</span>}
        <TurnstileWidget ref={humanCheck} action="resend_confirmation" tone="inherit" className="mt-2" />
      </>
    );

  // The emailed code confirms the account without leaving the app (the link
  // would open in Safari on a phone). The code form itself renders below the
  // sign-in form, since forms can't be nested.
  const codeControl = showCode ? null : (
    <button
      type="button"
      onClick={() => setShowCode(true)}
      className="mt-2 block font-medium underline hover:no-underline"
    >
      Have a code from the email? Enter it
    </button>
  );

  return (
    <AuthShell
      title="Welcome back"
      subtitle={
        <>
          Your adventure continues <Compass aria-hidden="true" className="w-4 h-4 inline text-amber-500" />
        </>
      }
      links={
        <>
          <p>
            <Link href="/forgot-password" className={AUTH_LINK_CLASS}>
              Forgot password?
            </Link>
          </p>
          <p>
            Don&apos;t have an account?{" "}
            <Link href={registerHref} className={AUTH_LINK_CLASS}>
              Sign up
            </Link>
          </p>
        </>
      }
    >
      {needsTotp ? (
        <TotpChallenge
          onVerified={() => {
            router.push(next);
            router.refresh();
          }}
          onCancel={async () => {
            const supabase = createSupabaseBrowserClient();
            await supabase.auth.signOut().catch(() => {});
            setNeedsTotp(false);
            setCodeSentTo("");
          }}
        />
      ) : codeSentTo ? (
        <section aria-labelledby="code-heading" className="space-y-4">
          <div className="space-y-2">
            <h2 id="code-heading" className="font-[family-name:var(--font-display)] font-semibold text-gray-900">
              Check your email
            </h2>
            <p className="text-sm text-gray-600">
              If there&apos;s a findamine account for <strong>{codeSentTo}</strong>, we just sent it a sign-in
              code. Type the code here, or use the button in the email. It can take a minute to arrive.
              Check your spam folder too.
            </p>
          </div>
          <EmailCodeForm
            email={codeSentTo}
            purpose="email"
            submitLabel="Sign in"
            autoFocus
            onVerified={() => {
              const supabase = createSupabaseBrowserClient();
              void finishSignIn(supabase);
            }}
          />
          {codeError && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
              {codeError}
            </div>
          )}
          <p role="status" className="text-sm text-green-800 empty:hidden">
            {codeNotice}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
            <button
              type="button"
              onClick={handleEmailCode}
              disabled={codeSending || newCodeWait > 0}
              className="min-h-8 font-medium text-brand hover:underline disabled:text-gray-500 disabled:no-underline"
            >
              {codeSending ? "Sending..." : newCodeWait > 0 ? `Send a new code (${newCodeWait}s)` : "Send a new code"}
            </button>
            <button type="button" onClick={backToPassword} className="min-h-8 font-medium text-brand hover:underline">
              Use my password instead
            </button>
          </div>
        </section>
      ) : (
        <>
          <OAuthButtons next={next} mode="signin" showPasskey />
          <form onSubmit={handleLogin} className="space-y-4">
          {notice === "confirmed" && !error && (
            <div role="status" className="rounded-xl bg-green-50 border border-green-100 p-3 text-sm text-green-800">
              Your email is confirmed. Please sign in to continue.
            </div>
          )}

          {notice === "link_invalid" && !error && (
            <div role="status" className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-sm text-amber-800">
              That link is invalid or has expired. If you&apos;ve already confirmed your email, just sign in.
              Otherwise enter your email below and we&apos;ll send a new confirmation link.
              <div className="mt-2">{resendControl}</div>
              {codeControl}
            </div>
          )}

          {notice === "signin_link_invalid" && !error && (
            <div role="status" className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-sm text-amber-800">
              That sign-in link has expired or was already used.{" "}
              {emailSignIn ? "Ask for a new code below, or sign in with your password." : "Please sign in with your password."}
            </div>
          )}

          {notice === "callback_failed" && !error && (
            <div role="status" className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-sm text-amber-800">
              We couldn&apos;t finish signing you in. Please try again.
            </div>
          )}

          {notice === "social_signup_closed" && !error && (
            <div role="status" className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-sm text-amber-800">
              We didn&apos;t find a Findamine account for that sign-in.{" "}
              <Link href={registerHref} className="font-medium underline hover:no-underline">
                Sign up with your email
              </Link>{" "}
              to create one. If you already have an account, sign in the way you usually do.
            </div>
          )}

          {notice === "social_email_unverified" && !error && (
            <div role="status" className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-sm text-amber-800">
              That sign-in didn&apos;t share a confirmed email address, so we can&apos;t set up an account with it.{" "}
              <Link href={registerHref} className="font-medium underline hover:no-underline">
                Sign up with your email
              </Link>{" "}
              instead.
            </div>
          )}

          {notice === "social_email_in_use" && !error && (
            <div role="status" className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-sm text-amber-800">
              A Findamine account already uses that email address. Please sign in the way you usually do.
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
              {error}
              {unconfirmed && (
                <>
                  <div className="mt-2">{resendControl}</div>
                  {codeControl}
                </>
              )}
            </div>
          )}

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
              Email
            </label>
            <input
              id="email"
              ref={emailInput}
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={AUTH_INPUT_CLASS}
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={AUTH_INPUT_CLASS}
              placeholder="Your password"
            />
          </div>

          <Button type="submit" block disabled={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </Button>

          {emailSignIn && (
            <div className="space-y-3">
              <div className="flex items-center gap-3 text-xs text-gray-500" aria-hidden="true">
                <span className="h-px flex-1 bg-gray-200" />
                or
                <span className="h-px flex-1 bg-gray-200" />
              </div>
              <Button type="button" variant="secondary" block onClick={handleEmailCode}
                disabled={codeSending || newCodeWait > 0}
              >
                {codeSending
                  ? "Sending..."
                  : newCodeWait > 0
                    ? `Email me a sign-in code (${newCodeWait}s)`
                    : "Email me a sign-in code"}
              </Button>
              <p className="text-center text-xs text-gray-500">No password needed. We&apos;ll email you a 6-digit code.</p>
              {codeError && (
                <div role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
                  {codeError}
                </div>
              )}
            </div>
          )}
        </form>
        </>
      )}

      {/* Stays in one place while the form and the code panel swap, so the
          check is not thrown away and started again. */}
      {codeAsked && <TurnstileWidget ref={codeCheck} action="email_sign_in" className="mt-4" />}

      {showCode && !codeSentTo && (
        <section aria-label="Confirm with a code" className="mt-6 border-t border-gray-100 pt-5 space-y-2">
          <p className="text-sm text-gray-600">
            Enter the code from your confirmation email for <strong>{email.trim().toLowerCase() || "your address"}</strong>.
          </p>
          <EmailCodeForm
            email={email}
            purpose="email"
            autoFocus
            onVerified={() => {
              const supabase = createSupabaseBrowserClient();
              void finishSignIn(supabase);
            }}
          />
        </section>
      )}
    </AuthShell>
  );
}
