"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { postJson } from "@/app/login/auth-client";
import AuthShell, { AUTH_INPUT_CLASS, AUTH_LINK_CLASS } from "@/app/login/auth-shell";
import EmailCodeForm from "@/app/login/email-code-form";
import OAuthButtons from "@/components/auth/oauth-buttons";
import { finishSignupPath } from "@/lib/auth/signup-completion";
import { safeNextPath } from "@/lib/utils/safe-next-path";
import { SignupNameFields, SignupRoleFields, useSignupDetails } from "@/components/auth/signup-fields";
import { PASSWORD_LENGTH_HINT, PASSWORD_MIN_LENGTH } from "@/lib/auth/password-rules";
import { TurnstileWidget, humanToken, type HumanCheckHandle } from "@/components/bot/turnstile-widget";

type Outcome = { resent: boolean; referralApplied: boolean | null };

interface RegisterFormProps {
  /** Offer Google, Apple, Facebook and LinkedIn. Off unless the server setting is on. */
  socialSignUp?: boolean;
}

export default function RegisterForm({ socialSignUp = false }: RegisterFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const details = useSignupDetails();
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [loading, setLoading] = useState(false);
  const humanCheck = useRef<HumanCheckHandle>(null);
  const searchParams = useSearchParams();
  const router = useRouter();
  const referralCode = searchParams.get("ref")?.trim().toUpperCase() || "";
  // Deep link to return to after confirming; the server validates it.
  const next = searchParams.get("next") || "";
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : "/login";

  async function handleRegister(e: React.FormEvent) {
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

    // postJson never throws: a dropped connection or a non-JSON error page
    // comes back as a message instead of leaving the button stuck.
    const result = await postJson(
      "/api/v1/auth/register",
      {
        email: email.trim().toLowerCase(),
        password,
        ...details.payload,
        referral_code: referralCode || undefined,
        next: next || undefined,
        turnstile_token: human.token,
      },
      "Registration failed. Please check your details and try again."
    );
    setLoading(false);

    if (!result.ok) {
      // A token works once, so the next try needs a new one.
      humanCheck.current?.reset();
      setError(result.error);
      return;
    }

    const applied = result.data.referral_applied;
    setOutcome({
      resent: result.data.resent === true,
      referralApplied: typeof applied === "boolean" ? applied : null,
    });
  }

  if (outcome) {
    return (
      <AuthShell
        title="Check your email"
        subtitle="One more step to start exploring"
        links={
          <p>
            <Link href={loginHref} className={AUTH_LINK_CLASS}>
              Back to sign in
            </Link>
          </p>
        }
      >
        <div className="space-y-4 text-center text-sm">
          {outcome.resent ? (
            <p className="text-gray-600">
              You already started signing up with <strong>{email.trim().toLowerCase()}</strong>, so
              we&apos;ve re-sent your confirmation email. The password you chose the first time
              still applies; if you don&apos;t remember it, you can reset it after confirming.
            </p>
          ) : (
            <p className="text-gray-600">
              We sent a confirmation email to <strong>{email.trim().toLowerCase()}</strong>. Enter the
              code from it below, or tap the link in it.
            </p>
          )}
          <EmailCodeForm
            email={email}
            purpose="email"
            onVerified={() => {
              router.push(safeNextPath(next, "/dashboard"));
              router.refresh();
            }}
            failureHint={
              <>
                Already confirmed with the link?{" "}
                <Link href={loginHref} className="font-medium underline hover:no-underline">
                  Sign in
                </Link>
                .
              </>
            }
          />
          <p className="text-gray-500">
            It can take a minute to arrive. Check your spam or junk folder too.
          </p>
          {referralCode && outcome.referralApplied === false && (
            <p className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-amber-800">
              Your account was created, but invite code <strong>{referralCode}</strong> wasn&apos;t
              recognized, so it wasn&apos;t applied. Ask your friend to check their code.
            </p>
          )}
          {referralCode && outcome.referralApplied === true && (
            <p className="rounded-xl bg-sky-50 border border-sky-100 p-3 text-sky-800">
              Invite code <strong>{referralCode}</strong> was applied.
            </p>
          )}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Join the adventure"
      subtitle={
        <>
          Create your explorer account <MapPin aria-hidden="true" className="w-4 h-4 inline text-amber-500" />
        </>
      }
      links={
        <p>
          Already have an account?{" "}
          <Link href={loginHref} className={AUTH_LINK_CLASS}>
            Sign in
          </Link>
        </p>
      }
    >
      {socialSignUp && <OAuthButtons next={finishSignupPath(next, referralCode)} mode="signup" />}
      <form onSubmit={handleRegister} className="space-y-4">
        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {referralCode && (
          <div className="rounded-xl bg-sky-50 border border-sky-100 p-3 text-sm text-sky-800 flex items-center gap-2">
            <Users className="w-4 h-4 shrink-0" />
            <span>
              Invited by a friend — we&apos;ll check code <strong>{referralCode}</strong> when
              you join and tell you if it was applied.
            </span>
          </div>
        )}

        <SignupNameFields details={details} />

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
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
            minLength={PASSWORD_MIN_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={AUTH_INPUT_CLASS}
            placeholder={PASSWORD_LENGTH_HINT}
          />
        </div>

        <SignupRoleFields details={details} />

        <TurnstileWidget ref={humanCheck} action="signup" />

        <Button type="submit" block disabled={loading || !details.confirmed}>
          {loading ? "Creating account..." : "Start exploring"}
        </Button>
      </form>
    </AuthShell>
  );
}
