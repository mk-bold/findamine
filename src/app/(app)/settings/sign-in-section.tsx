"use client";

import { useEffect, useId, useRef, useState } from "react";
import { postJson } from "@/app/login/auth-client";
import { forgetPushDevice } from "@/lib/native/push";
import { PASSWORD_LENGTH_HINT, PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT_MESSAGE } from "@/lib/auth/password-rules";
import TotpSetup from "@/components/settings/totp-setup";

const INPUT_CLASS =
  "block w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm focus:bg-white focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 transition";
const PRIMARY_BUTTON_CLASS =
  "min-h-11 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-dark disabled:opacity-50 transition";
const QUIET_BUTTON_CLASS =
  "min-h-11 rounded-xl border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors";

interface SignInMethods {
  enabled: true;
  password: { can_change: boolean };
  email_code?: { available: boolean };
  totp?: { available: boolean };
}

function isSignInMethods(data: unknown): data is SignInMethods {
  const d = data as { enabled?: unknown; password?: { can_change?: unknown } } | null;
  return d?.enabled === true && typeof d.password?.can_change === "boolean";
}

function ChangePassword({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const ids = useId();

  useEffect(() => {
    if (open) currentRef.current?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    setCurrent("");
    setNext("");
    setShow(false);
    setError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (next.length < PASSWORD_MIN_LENGTH) {
      setError(PASSWORD_TOO_SHORT_MESSAGE);
      return;
    }
    setSaving(true);
    const result = await postJson(
      "/api/v1/auth/change-password",
      { current_password: current, new_password: next },
      "We couldn't change your password. Please try again."
    );
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    close();
    setDone(true);
  }

  if (!open) {
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            setDone(false);
            setOpen(true);
          }}
          className={QUIET_BUTTON_CLASS}
        >
          Change password
        </button>
        <p role="status" className="mt-2 text-sm font-medium text-green-700">
          {done ? "Password changed. Your other devices will ask for the new one." : ""}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {/* Tells a password manager which account these two boxes belong to. */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />

      <div>
        <label htmlFor={`${ids}-current`} className="block text-sm font-medium text-gray-700 mb-1">
          Current password
        </label>
        <input
          ref={currentRef}
          id={`${ids}-current`}
          type={show ? "text" : "password"}
          required
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          className={INPUT_CLASS}
        />
      </div>

      <div>
        <label htmlFor={`${ids}-new`} className="block text-sm font-medium text-gray-700 mb-1">
          New password
        </label>
        <input
          id={`${ids}-new`}
          type={show ? "text" : "password"}
          required
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          aria-describedby={`${ids}-hint`}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          className={INPUT_CLASS}
        />
        <p id={`${ids}-hint`} className="mt-1 text-xs text-gray-500">
          {PASSWORD_LENGTH_HINT}
        </p>
      </div>

      <label className="flex min-h-11 items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={show}
          onChange={(e) => setShow(e.target.checked)}
          className="h-4 w-4 rounded border-gray-300 text-brand focus:ring-brand"
        />
        Show passwords
      </label>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={saving} className={PRIMARY_BUTTON_CLASS}>
          {saving ? "Changing..." : "Change password"}
        </button>
        <button type="button" onClick={close} disabled={saving} className={QUIET_BUTTON_CLASS}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function SignOutEverywhere() {
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  async function signOutEverywhere() {
    setWorking(true);
    setError("");
    // Drop this phone's push token while the session still works, as a normal
    // sign-out does. A failure here must never block signing out.
    await forgetPushDevice().catch(() => {});
    const result = await postJson(
      "/api/v1/auth/sign-out-everywhere",
      {},
      "We couldn't sign you out everywhere. Please try again."
    );
    if (!result.ok) {
      setError(result.error);
      setWorking(false);
      return;
    }
    // A full page load, so nothing from the signed-in app is left in memory.
    window.location.assign("/");
  }

  return (
    <div>
      <h3 className="text-sm font-semibold text-gray-900">Sign out everywhere</h3>
      <p className="mt-1 text-sm text-gray-600">
        Signs you out on every phone, tablet and computer, including this one. Another device that is open right
        now can stay signed in for up to an hour.
      </p>

      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {asking ? (
        <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
          <p className="text-sm font-medium text-gray-900">Sign out on every device?</p>
          <p className="mt-1 text-sm text-gray-600">You&apos;ll need your password to sign in again.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={signOutEverywhere} disabled={working} className={PRIMARY_BUTTON_CLASS}>
              {working ? "Signing out..." : "Yes, sign out everywhere"}
            </button>
            <button type="button" onClick={() => setAsking(false)} disabled={working} className={QUIET_BUTTON_CLASS}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className={`mt-3 ${QUIET_BUTTON_CLASS}`}>
          Sign out everywhere
        </button>
      )}
    </div>
  );
}

/**
 * "Ways to sign in" on the Settings page. Renders nothing until the server
 * says the feature is on, so with the setting off the page is unchanged.
 */
export default function SignInSection({ email }: { email: string }) {
  const [methods, setMethods] = useState<SignInMethods | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/auth/sign-in-methods")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (!cancelled && isSignInMethods(data)) setMethods(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!methods) return null;

  return (
    <section
      aria-labelledby="sign-in-heading"
      className="rounded-2xl bg-white border border-gray-100 shadow-sm p-6 mb-6 space-y-6"
    >
      <h2 id="sign-in-heading" className="font-[family-name:var(--font-display)] font-semibold text-gray-900">
        Ways to sign in
      </h2>

      <div>
        <h3 className="text-sm font-semibold text-gray-900">Password</h3>
        {methods.password.can_change ? (
          <>
            <p className="mt-1 mb-3 text-sm text-gray-600">You sign in with your email and a password.</p>
            <ChangePassword email={email} />
          </>
        ) : (
          <p className="mt-1 text-sm text-gray-600">
            You sign in with a password. A parent or teacher looks after it for this account.
          </p>
        )}
      </div>

      {methods.email_code?.available && (
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Emailed code</h3>
          <p className="mt-1 text-sm text-gray-600">
            You can also sign in without your password. On the sign-in page, choose &ldquo;Email me a sign-in
            code&rdquo; and we&apos;ll send one to <strong className="break-all">{email}</strong>.
          </p>
        </div>
      )}

      {methods.totp?.available && <TotpSetup />}

      <SignOutEverywhere />
    </section>
  );
}
