"use client";

import { useEffect, useState } from "react";
import { KeyRound, Link2, Trash2, Unlink } from "lucide-react";
import { startRegistration } from "@simplewebauthn/browser";
import type { UserIdentity } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  CONSUMER_OAUTH_PROVIDERS,
  buildOAuthRedirectUrl,
  toSupabaseProvider,
  type ConsumerOAuthProvider,
} from "@/lib/auth/oauth-providers";

interface PasskeySummary {
  id: string;
  friendly_name: string | null;
  device_type: string | null;
  backed_up: boolean;
  created_at: string;
  last_used_at: string | null;
}

export default function ConnectedAccounts() {
  const [identities, setIdentities] = useState<UserIdentity[]>([]);
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [passkeyName, setPasskeyName] = useState("");

  async function loadAll() {
    const supabase = createSupabaseBrowserClient();
    const [idRes, pkRes] = await Promise.all([
      supabase.auth.getUserIdentities(),
      fetch("/api/v1/auth/passkeys").then((r) => (r.ok ? r.json() : { passkeys: [] })).catch(() => ({ passkeys: [] })),
    ]);
    if (idRes.data?.identities) setIdentities(idRes.data.identities);
    if (Array.isArray(pkRes.passkeys)) setPasskeys(pkRes.passkeys);
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleConnect(provider: ConsumerOAuthProvider) {
    setError("");
    setNotice("");
    setBusy(provider);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: linkErr } = await supabase.auth.linkIdentity({
        provider: toSupabaseProvider(provider),
        options: {
          redirectTo: buildOAuthRedirectUrl(window.location.origin, "/settings"),
        },
      });
      if (linkErr) {
        setError(linkErr.message || "Couldn't link that account.");
        setBusy(null);
      }
    } catch {
      setError("Couldn't start account linking.");
      setBusy(null);
    }
  }

  async function handleDisconnect(identity: UserIdentity) {
    setError("");
    setNotice("");
    setBusy(identity.id);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: unlinkErr } = await supabase.auth.unlinkIdentity(identity);
      if (unlinkErr) {
        setError(unlinkErr.message || "Couldn't disconnect that account.");
      } else {
        setNotice("Account disconnected.");
        await loadAll();
      }
    } catch {
      setError("Couldn't disconnect that account.");
    } finally {
      setBusy(null);
    }
  }

  async function handleAddPasskey() {
    setError("");
    setNotice("");
    setBusy("add-passkey");
    try {
      const optRes = await fetch("/api/v1/auth/passkeys/register/options", { method: "POST" });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData.options) {
        setError(optData.error || "Couldn't start passkey setup.");
        setBusy(null);
        return;
      }

      const attestation = await startRegistration({ optionsJSON: optData.options });
      const verifyRes = await fetch("/api/v1/auth/passkeys/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          response: attestation,
          friendly_name: passkeyName.trim() || "This device",
        }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        setError(verifyData.error || "Couldn't verify that passkey.");
        setBusy(null);
        return;
      }

      setPasskeyName("");
      setNotice("Passkey added.");
      await loadAll();
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        setError("Passkey setup was canceled.");
      } else {
        setError("Couldn't add a passkey on this browser.");
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleDeletePasskey(id: string) {
    setError("");
    setNotice("");
    setBusy(id);
    try {
      const res = await fetch("/api/v1/auth/passkeys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        setError("Couldn't remove that passkey.");
      } else {
        setNotice("Passkey removed.");
        await loadAll();
      }
    } catch {
      setError("Couldn't remove that passkey.");
    } finally {
      setBusy(null);
    }
  }

  const totalSignInMethods = identities.length + passkeys.length;

  return (
    <section
      aria-labelledby="connected-accounts-heading"
      className="rounded-2xl bg-white border border-gray-100 shadow-sm p-6 mb-6 space-y-6"
    >
      <div>
        <h2 id="connected-accounts-heading" className="font-[family-name:var(--font-display)] font-semibold text-gray-900">
          Connected accounts &amp; passkeys
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          Connect Google, Apple, Facebook, LinkedIn, or a passkey so any of them signs into this exact account.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl bg-green-50 border border-green-100 p-3 text-sm text-green-700">
          {notice}
        </p>
      )}

      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-gray-900">Sign-in providers</h3>
        {loading ? (
          <p className="text-sm text-gray-500">Loading connected providers...</p>
        ) : (
          <div className="divide-y divide-gray-100 rounded-xl border border-gray-200">
            {CONSUMER_OAUTH_PROVIDERS.map((p) => {
              const linked = identities.find((i) => i.provider === p.id);
              const canUnlink = Boolean(linked) && totalSignInMethods > 1;
              return (
                <div key={p.id} className="flex items-center justify-between px-4 py-3 text-sm">
                  <div>
                    <span className="font-medium text-gray-900">{p.label}</span>
                    <span className="ml-2 text-xs text-gray-500">
                      {linked ? "Connected" : "Not connected"}
                    </span>
                  </div>
                  {linked ? (
                    <button
                      type="button"
                      disabled={!canUnlink || busy !== null}
                      onClick={() => handleDisconnect(linked)}
                      title={canUnlink ? `Disconnect ${p.label}` : "Keep at least one sign-in method"}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                    >
                      <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                      {busy === linked.id ? "Removing..." : "Disconnect"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => handleConnect(p.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-brand hover:bg-gray-50 disabled:opacity-40"
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {busy === p.id ? "Connecting..." : "Connect"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-900">Passkeys</h3>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={passkeyName}
            onChange={(e) => setPasskeyName(e.target.value)}
            placeholder="Passkey label (e.g. MacBook Touch ID)"
            maxLength={80}
            className="flex-1 min-w-[200px] rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm focus:bg-white focus:border-brand focus:outline-none"
          />
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleAddPasskey}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50 transition"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {busy === "add-passkey" ? "Adding..." : "Add a passkey"}
          </button>
        </div>

        {passkeys.length > 0 && (
          <div className="divide-y divide-gray-100 rounded-xl border border-gray-200">
            {passkeys.map((pk) => (
              <div key={pk.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <p className="font-medium text-gray-900">{pk.friendly_name || "Passkey"}</p>
                  <p className="text-xs text-gray-500">
                    Added {new Date(pk.created_at).toLocaleDateString()}
                    {pk.last_used_at ? ` · Last used ${new Date(pk.last_used_at).toLocaleDateString()}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => handleDeletePasskey(pk.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {busy === pk.id ? "Removing..." : "Remove"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
