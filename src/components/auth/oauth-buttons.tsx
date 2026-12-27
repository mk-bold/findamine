"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { startAuthentication } from "@simplewebauthn/browser";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  CONSUMER_OAUTH_PROVIDERS,
  buildOAuthRedirectUrl,
  toSupabaseProvider,
  type ConsumerOAuthProvider,
} from "@/lib/auth/oauth-providers";
import { safeNextPath } from "@/lib/utils/safe-next-path";

function ProviderIcon({ provider }: { provider: ConsumerOAuthProvider }) {
  switch (provider) {
    case "google":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
          />
        </svg>
      );
    case "apple":
      return (
        <svg className="h-4 w-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43Zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45Z" />
        </svg>
      );
    case "facebook":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#1877F2"
            d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.413c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073Z"
          />
        </svg>
      );
    case "linkedin_oidc":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#0A66C2"
            d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286ZM5.337 7.433a2.062 2.062 0 1 1 0-4.124 2.062 2.062 0 0 1 0 4.124Zm1.782 13.019H3.555V9h3.564v11.452ZM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003Z"
          />
        </svg>
      );
  }
}

interface OAuthButtonsProps {
  next: string;
  mode: "signin" | "signup";
  showPasskey?: boolean;
}

export default function OAuthButtons({ next, mode, showPasskey = false }: OAuthButtonsProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const router = useRouter();
  const target = safeNextPath(next, "/dashboard");

  async function handleOAuth(provider: ConsumerOAuthProvider) {
    setError("");
    setBusy(provider);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: toSupabaseProvider(provider),
        options: {
          redirectTo: buildOAuthRedirectUrl(window.location.origin, target),
        },
      });
      if (oauthErr) {
        setError(oauthErr.message || "Couldn't start sign-in. Please try again.");
        setBusy(null);
      }
    } catch {
      setError("Couldn't start sign-in. Please check your connection and try again.");
      setBusy(null);
    }
  }

  async function handlePasskeySignIn() {
    setError("");
    setBusy("passkey");
    try {
      const optRes = await fetch("/api/v1/auth/passkeys/login/options", { method: "POST" });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData.options) {
        setError(optData.error || "Passkey sign-in isn't available right now.");
        setBusy(null);
        return;
      }

      const assertion = await startAuthentication({ optionsJSON: optData.options });
      const verifyRes = await fetch("/api/v1/auth/passkeys/login/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          response: assertion,
          challenge: optData.options.challenge,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        setError(verifyData.error || "Passkey sign-in failed. Please try again.");
        setBusy(null);
        return;
      }

      router.push(target);
      router.refresh();
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        setError("Passkey prompt was canceled.");
      } else {
        setError("Couldn't sign in with a passkey on this device.");
      }
      setBusy(null);
    }
  }

  const verb = mode === "signup" ? "Continue with" : "Sign in with";

  return (
    <div className="space-y-3">
      {error && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        {CONSUMER_OAUTH_PROVIDERS.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={busy !== null}
            onClick={() => handleOAuth(p.id)}
            aria-label={`${verb} ${p.label}`}
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-800 shadow-xs hover:bg-gray-50 disabled:opacity-50 transition"
          >
            <ProviderIcon provider={p.id} />
            <span>{busy === p.id ? "Opening..." : p.label}</span>
          </button>
        ))}
      </div>

      {showPasskey && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={handlePasskeySignIn}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-50 transition"
        >
          <KeyRound className="h-4 w-4 text-gray-600" aria-hidden="true" />
          <span>{busy === "passkey" ? "Checking passkey..." : "Sign in with a passkey"}</span>
        </button>
      )}

      <div className="relative py-1">
        <div className="absolute inset-0 flex items-center" aria-hidden="true">
          <div className="w-full border-t border-gray-200" />
        </div>
        <div className="relative flex justify-center text-xs uppercase tracking-wide">
          <span className="bg-white px-2.5 text-gray-400">or with email</span>
        </div>
      </div>
    </div>
  );
}
