"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { postJson } from "@/app/login/auth-client";
import AuthShell, { AUTH_INPUT_CLASS, AUTH_LINK_CLASS } from "@/app/login/auth-shell";
import EmailCodeForm from "@/app/login/email-code-form";
import OAuthButtons from "@/components/auth/oauth-buttons";
import { safeNextPath } from "@/lib/utils/safe-next-path";
import { asksFullName, FULL_NAME_MAX } from "@/lib/utils/registration";
import { PRIVACY_PATH, TERMS_PATH } from "@/lib/constants/legal";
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
  const [displayName, setDisplayName] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState("adult");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  // The clickwrap (decision D2): unticked until the person ticks it.
  const [termsAccepted, setTermsAccepted] = useState(false);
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
  // Everyone who signs up confirms their age range: teens 13+, everyone else
  // (adults, parents, teachers) 18+. No date of birth is asked for (App Store
  // guideline 5.1.1(v)).
  // Full name is asked of adult roles only; teens are never asked for one.
  const needsFullName = asksFullName(role);
  // Adults, parents and teachers confirm 18 or older with the age box; the
  // server records it (and requires it for parent, teacher and creator roles).
  const adultRole = role !== "teen";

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
        display_name: displayName,
        full_name: needsFullName ? fullName : undefined,
        role,
        age_confirmed: ageConfirmed,
        adult_confirmed: adultRole && ageConfirmed,
        accept_terms: termsAccepted,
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
      {socialSignUp && <OAuthButtons next={next || "/dashboard"} mode="signup" />}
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

        <div>
          <label htmlFor="displayName" className="block text-sm font-medium text-gray-700 mb-1">
            Player name
          </label>
          <input
            id="displayName"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            autoComplete="nickname"
            aria-describedby="displayNameHelp"
            className={AUTH_INPUT_CLASS}
          />
          <p id="displayNameHelp" className="mt-1 text-xs text-gray-500">
            Shown to other players in Findamine.
          </p>
        </div>

        {needsFullName && (
          <div>
            <label htmlFor="fullName" className="block text-sm font-medium text-gray-700 mb-1">
              Full name
            </label>
            <input
              id="fullName"
              type="text"
              required
              autoComplete="name"
              maxLength={FULL_NAME_MAX}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              aria-describedby="fullNameHelp"
              className={AUTH_INPUT_CLASS}
            />
            <p id="fullNameHelp" className="mt-1 text-xs text-gray-500">
              Your first and last name.
            </p>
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

        <div>
          <label htmlFor="role" className="block text-sm font-medium text-gray-700 mb-1">
            I am a...
          </label>
          {/* appearance-none so the select matches the inputs' height and
              text inset on every browser; the chevron replaces the native one. */}
          <div className="relative">
            <select
              id="role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setAgeConfirmed(false);
              }}
              className={`${AUTH_INPUT_CLASS} appearance-none pr-10`}
            >
              <option value="adult">College student / adult player (18+)</option>
              <option value="teen">Teen player (13-17)</option>
              <option value="teacher">Teacher / instructor</option>
              <option value="parent">Parent</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500"
            />
          </div>
        </div>

        <label htmlFor="ageConfirm" className="flex items-start gap-2.5 text-sm text-gray-700">
          <input
            id="ageConfirm"
            type="checkbox"
            required
            checked={ageConfirmed}
            onChange={(e) => setAgeConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-brand focus:ring-brand/30"
          />
          <span>
            {role === "teen" ? "I confirm I am 13 or older." : "I confirm I am 18 or older."}
          </span>
        </label>

        {role === "teen" && (
          <div className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-xs text-amber-800">
            <strong>Under 13?</strong> You can&apos;t create an account here yourself.
            Please ask a parent or teacher for help.
          </div>
        )}

        <div>
          <label htmlFor="acceptTerms" className="flex items-start gap-2.5 text-sm text-gray-700">
            <input
              id="acceptTerms"
              type="checkbox"
              required
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              aria-describedby={role === "teen" ? "acceptTermsHelp" : undefined}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-brand focus:ring-brand/30"
            />
            <span>
              I agree to the{" "}
              <Link href={TERMS_PATH} className="text-brand hover:underline font-medium">Terms of Use</Link>
              {" "}and the{" "}
              <Link href={PRIVACY_PATH} className="text-brand hover:underline font-medium">Privacy Policy</Link>.
            </span>
          </label>
          {role === "teen" && (
            <p id="acceptTermsHelp" className="mt-1 pl-6.5 text-xs text-gray-500">
              If you are under 18, read these terms with a parent or guardian.
            </p>
          )}
        </div>

        <TurnstileWidget ref={humanCheck} action="signup" />

        <Button type="submit" block disabled={loading || !ageConfirmed || !termsAccepted}>
          {loading ? "Creating account..." : "Start exploring"}
        </Button>
      </form>
    </AuthShell>
  );
}
