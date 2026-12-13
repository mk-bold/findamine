"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

interface ChildConsentItem {
  id: string;
  display_name: string;
  account_status: string;
  consent: {
    id: string;
    granted: boolean;
    verified_at: string | null;
    revoked_at: string | null;
    method: string | null;
    scopes: string[];
  } | null;
  photo_upload_allowed: boolean;
  photo_upload_reason: string;
}

function describeStatus(item: ChildConsentItem): string {
  if (!item.consent) return "No parental consent record";
  if (item.consent.revoked_at) return "Consent revoked";
  if (item.consent.verified_at && item.consent.granted) return "Account verified";
  return "Waiting for parent verification";
}

export function ParentalConsentCard() {
  const [items, setItems] = useState<ChildConsentItem[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/consent/parental")
      .then((res) => (res.ok ? res.json() : { children: [] }))
      .then((data: { children?: ChildConsentItem[] }) => {
        if (!cancelled) setItems(data.children ?? []);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleRevoke(item: ChildConsentItem) {
    if (
      !window.confirm(
        `Revoke parental consent for ${item.display_name}? Any shared photos will be removed and future photo sharing will stay blocked.`
      )
    ) {
      return;
    }
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/v1/consent/parental/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: item.id }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        revoked_at?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not revoke consent. Please try again.");
        return;
      }
      setItems((prev) =>
        (prev ?? []).map((row) =>
          row.id === item.id && row.consent
            ? {
                ...row,
                consent: { ...row.consent, granted: false, revoked_at: data.revoked_at ?? new Date().toISOString() },
                photo_upload_allowed: false,
                photo_upload_reason: "consent_revoked",
              }
            : row
        )
      );
      setNotice(`Parental consent revoked for ${item.display_name}.`);
    } catch {
      setError("Could not revoke consent. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  if (items === null || items.length === 0) return null;

  return (
    <section
      aria-labelledby="parental-consent-heading"
      className="rounded-2xl bg-white border border-gray-100 shadow-sm p-6 mt-6 space-y-4"
    >
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-5 h-5 text-brand" />
        <h2 id="parental-consent-heading" className="font-[family-name:var(--font-display)] font-semibold text-gray-900">
          Child accounts &amp; parental consent
        </h2>
      </div>
      <p className="text-sm text-gray-600">
        Review or revoke parental consent for your linked child accounts. Child photos stay on the device only.
      </p>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium text-green-700">
          {notice}
        </p>
      )}

      <div className="space-y-3">
        {items.map((item) => {
          const alreadyRevoked = Boolean(item.consent?.revoked_at) || !item.consent;
          return (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4"
            >
              <div>
                <p className="text-sm font-medium text-gray-900">{item.display_name}</p>
                <p className="text-xs text-gray-600 mt-0.5">
                  {describeStatus(item)} · Photo sharing: {item.photo_upload_allowed ? "Allowed" : "Device only"}
                </p>
              </div>
              {!alreadyRevoked && (
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => handleRevoke(item)}
                  className="min-h-11 rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  {busyId === item.id ? "Revoking..." : "Revoke consent"}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
