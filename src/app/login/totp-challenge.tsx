"use client";

import { useId, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { NETWORK_ERROR_MESSAGE } from "./auth-client";
import { AUTH_INPUT_CLASS } from "./auth-shell";
import { TOTP_CODE_LENGTH, cleanTotpCode, describeTotpError } from "@/lib/auth/totp";

interface TotpChallengeProps {
  onVerified: () => void;
  onCancel: () => void;
}

export default function TotpChallenge({ onVerified, onCancel }: TotpChallengeProps) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const inputId = useId();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (code.length < TOTP_CODE_LENGTH) {
      setError(`Enter the ${TOTP_CODE_LENGTH}-digit code from your authenticator app.`);
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data: factorsData, error: listErr } = await supabase.auth.mfa.listFactors();
      if (listErr) {
        setError(describeTotpError(listErr));
        setLoading(false);
        return;
      }
      const totpFactor = (factorsData?.totp ?? []).find((f) => f.status === "verified");
      if (!totpFactor) {
        // Factor was removed (e.g. by an admin) — let the session proceed.
        onVerified();
        return;
      }
      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId: totpFactor.id,
        code,
      });
      if (verifyErr) {
        setError(describeTotpError(verifyErr));
        setLoading(false);
        return;
      }
    } catch {
      setError(NETWORK_ERROR_MESSAGE);
      setLoading(false);
      return;
    }

    onVerified();
  }

  return (
    <section aria-labelledby="totp-heading" className="space-y-4">
      <div className="space-y-2">
        <h2 id="totp-heading" className="font-[family-name:var(--font-display)] font-semibold text-gray-900">
          Two-step verification
        </h2>
        <p className="text-sm text-gray-600">
          Enter the 6-digit code from your authenticator app to finish signing in.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3 text-left" noValidate>
        <label htmlFor={inputId} className="block text-sm font-medium text-gray-700">
          Authenticator code
        </label>
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(cleanTotpCode(e.target.value))}
          className={`${AUTH_INPUT_CLASS} text-center font-mono text-lg tracking-[0.4em]`}
          placeholder="123456"
        />
        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
            {error}
          </div>
        )}
        <Button type="submit" block disabled={loading}>
          {loading ? "Checking..." : "Verify and sign in"}
        </Button>
      </form>

      <div className="text-center text-sm">
        <button
          type="button"
          onClick={onCancel}
          className="font-medium text-gray-600 underline hover:text-gray-900"
        >
          Use a different account
        </button>
      </div>
    </section>
  );
}
