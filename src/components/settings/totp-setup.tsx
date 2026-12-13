"use client";

import { useEffect, useId, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  LOST_PHONE_WARNING,
  TOTP_CODE_LENGTH,
  cleanTotpCode,
  describeTotpError,
} from "@/lib/auth/totp";

const INPUT_CLASS =
  "block w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm focus:bg-white focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 transition";
const PRIMARY_BUTTON_CLASS =
  "min-h-11 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-dark disabled:opacity-50 transition";
const QUIET_BUTTON_CLASS =
  "min-h-11 rounded-xl border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors";

interface VerifiedFactor {
  id: string;
  friendly_name?: string | null;
}

interface PendingEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
}

export default function TotpSetup() {
  const [factors, setFactors] = useState<VerifiedFactor[] | null>(null);
  const [enrolling, setEnrolling] = useState<PendingEnrollment | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [code, setCode] = useState("");
  const [working, setWorking] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const codeInputId = useId();

  async function refreshFactors() {
    const supabase = createSupabaseBrowserClient();
    const { data, error: listErr } = await supabase.auth.mfa.listFactors();
    if (listErr) {
      setError(describeTotpError(listErr));
      setFactors([]);
      return;
    }
    const verified = (data?.totp ?? []).filter((f) => f.status === "verified");
    setFactors(verified.map((f) => ({ id: f.id, friendly_name: f.friendly_name })));
  }

  useEffect(() => {
    let cancelled = false;
    const supabase = createSupabaseBrowserClient();
    supabase.auth.mfa
      .listFactors()
      .then(({ data, error: listErr }) => {
        if (cancelled) return;
        if (listErr) {
          setFactors([]);
          return;
        }
        const verified = (data?.totp ?? []).filter((f) => f.status === "verified");
        setFactors(verified.map((f) => ({ id: f.id, friendly_name: f.friendly_name })));
      })
      .catch(() => {
        if (!cancelled) setFactors([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function startEnroll() {
    setError("");
    setStatus("");
    setWorking(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data: existing } = await supabase.auth.mfa.listFactors();
      // Clean up any abandoned unverified TOTP factors so enroll does not collide.
      for (const f of existing?.all ?? []) {
        if (f.factor_type === "totp" && f.status === "unverified") {
          await supabase.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
        }
      }
      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Findamine",
      });
      if (enrollErr || !data?.totp) {
        setError(describeTotpError(enrollErr));
        setWorking(false);
        return;
      }
      setEnrolling({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setCode("");
      setShowSecret(false);
    } catch {
      setError("We couldn't start authenticator setup. Please try again.");
    } finally {
      setWorking(false);
    }
  }

  async function cancelEnroll() {
    if (!enrolling) return;
    const id = enrolling.factorId;
    setEnrolling(null);
    setCode("");
    setError("");
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.mfa.unenroll({ factorId: id }).catch(() => {});
  }

  async function verifyEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!enrolling) return;
    setError("");
    if (code.length < TOTP_CODE_LENGTH) {
      setError(`Enter the ${TOTP_CODE_LENGTH}-digit code from your authenticator app.`);
      return;
    }
    setWorking(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId: enrolling.factorId,
        code,
      });
      if (verifyErr) {
        setError(describeTotpError(verifyErr));
        setWorking(false);
        return;
      }
      setEnrolling(null);
      setCode("");
      setStatus("Authenticator app turned on.");
      await refreshFactors();
    } catch {
      setError("We couldn't verify that code. Please try again.");
    } finally {
      setWorking(false);
    }
  }

  async function removeFactor(factorId: string) {
    setError("");
    setStatus("");
    setWorking(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: unenrollErr } = await supabase.auth.mfa.unenroll({ factorId });
      if (unenrollErr) {
        setError(describeTotpError(unenrollErr));
        setWorking(false);
        return;
      }
      setConfirmRemoveId(null);
      setStatus("Authenticator app removed.");
      await refreshFactors();
    } catch {
      setError("We couldn't remove your authenticator app. Please try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div>
      <h3 className="text-sm font-semibold text-gray-900">Authenticator app</h3>
      <p className="mt-1 text-sm text-gray-600">
        Add a 6-digit code from an authenticator app (like Google Authenticator, Apple Passwords, or 1Password) when
        you sign in.
      </p>

      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="mt-3 text-sm font-medium text-green-700">
          {status}
        </p>
      )}

      {factors === null ? (
        <p className="mt-3 text-sm text-gray-500">Checking authenticator status...</p>
      ) : enrolling ? (
        <form onSubmit={verifyEnroll} className="mt-4 space-y-4 rounded-xl border border-gray-200 bg-gray-50 p-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {LOST_PHONE_WARNING}
          </div>

          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={enrolling.qrCode}
              alt="QR code for your authenticator app"
              className="h-44 w-44 rounded-lg border border-gray-200 bg-white p-2"
            />
            <button
              type="button"
              onClick={() => setShowSecret((s) => !s)}
              className="text-xs font-medium text-brand hover:underline"
            >
              {showSecret ? "Hide setup key" : "Can't scan? Show setup key"}
            </button>
            {showSecret && (
              <code className="break-all rounded-lg bg-white px-3 py-1.5 font-mono text-xs text-gray-800 border border-gray-200">
                {enrolling.secret}
              </code>
            )}
          </div>

          <div>
            <label htmlFor={codeInputId} className="block text-sm font-medium text-gray-700 mb-1">
              6-digit code from your app
            </label>
            <input
              id={codeInputId}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              required
              value={code}
              onChange={(e) => setCode(cleanTotpCode(e.target.value))}
              className={`${INPUT_CLASS} text-center font-mono text-lg tracking-[0.4em]`}
              placeholder="123456"
            />
          </div>

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={working} className={PRIMARY_BUTTON_CLASS}>
              {working ? "Verifying..." : "Verify and turn on"}
            </button>
            <button type="button" onClick={cancelEnroll} disabled={working} className={QUIET_BUTTON_CLASS}>
              Cancel
            </button>
          </div>
        </form>
      ) : factors.length > 0 ? (
        <div className="mt-3 space-y-3">
          {factors.map((f) => (
            <div key={f.id} className="rounded-xl border border-gray-200 bg-gray-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    {f.friendly_name || "Authenticator app"} is on
                  </p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    If you lose your phone, an admin can remove this after checking who you are.
                  </p>
                </div>
                {confirmRemoveId !== f.id && (
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveId(f.id)}
                    disabled={working}
                    className={QUIET_BUTTON_CLASS}
                  >
                    Remove authenticator app
                  </button>
                )}
              </div>
              {confirmRemoveId === f.id && (
                <div className="mt-3 flex flex-wrap gap-3 border-t border-gray-200 pt-3">
                  <button
                    type="button"
                    onClick={() => removeFactor(f.id)}
                    disabled={working}
                    className={PRIMARY_BUTTON_CLASS}
                  >
                    {working ? "Removing..." : "Yes, remove it"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveId(null)}
                    disabled={working}
                    className={QUIET_BUTTON_CLASS}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <button type="button" onClick={startEnroll} disabled={working} className={`mt-3 ${QUIET_BUTTON_CLASS}`}>
          {working ? "Starting..." : "Add authenticator app"}
        </button>
      )}
    </div>
  );
}
