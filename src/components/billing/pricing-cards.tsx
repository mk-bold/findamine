"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Check, CreditCard, Sparkles } from "lucide-react";
import { PLAN_CATALOG, type PaidPlanKey } from "@/lib/billing/plans";
import { isNativeApp } from "@/lib/native/platform";

interface BillingStatus {
  plan_key: string;
  status: string;
  has_customer: boolean;
  max_players_per_hunt: number;
  event_passes: { id: string; max_players: number }[];
}

export default function PricingCards({ checkoutParam }: { checkoutParam?: string }) {
  const [annual, setAnnual] = useState(true);
  const nativeApp = useSyncExternalStore(
    () => () => {},
    () => isNativeApp(),
    () => false
  );
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const router = useRouter();

  useEffect(() => {
    fetch("/api/v1/billing/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.plan_key === "string") setBilling(data);
      })
      .catch(() => {});
  }, []);

  async function startCheckout(planKey: PaidPlanKey) {
    setError("");
    setBusy(planKey);
    try {
      const res = await fetch("/api/v1/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan_key: planKey }),
      });
      if (res.status === 401) {
        router.push("/login?next=/pricing");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error || "Couldn't start checkout right now.");
        setBusy(null);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setError("Couldn't reach the server. Please try again.");
      setBusy(null);
    }
  }

  async function openPortal() {
    setError("");
    setBusy("portal");
    try {
      const res = await fetch("/api/v1/billing/portal", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error || "Couldn't open billing portal.");
        setBusy(null);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setError("Couldn't open billing portal.");
      setBusy(null);
    }
  }

  return (
    <div className="space-y-8">
      {checkoutParam === "success" && (
        <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
          Payment confirmed! Your upgraded player capacity and creator tools are active.
        </div>
      )}
      {checkoutParam === "canceled" && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Checkout was canceled. No charge was made.
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {billing && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-4 text-sm">
          <div>
            <span className="font-semibold text-gray-900">Your current limit:</span>{" "}
            <span className="text-gray-700">
              Up to {billing.max_players_per_hunt} players per hunt ({billing.plan_key.replace(/_/g, " ")})
            </span>
          </div>
          {billing.has_customer && !nativeApp && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={openPortal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
            >
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              {busy === "portal" ? "Opening..." : "Manage billing"}
            </button>
          )}
        </div>
      )}

      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => setAnnual(false)}
          className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
            !annual ? "bg-brand text-white" : "bg-white text-gray-700 border border-gray-200"
          }`}
        >
          Monthly
        </button>
        <button
          type="button"
          onClick={() => setAnnual(true)}
          className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
            annual ? "bg-brand text-white" : "bg-white text-gray-700 border border-gray-200"
          }`}
        >
          Annual (Save 30%)
        </button>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {PLAN_CATALOG.map((plan) => {
          let priceLabel = "$0";
          let periodLabel = "forever";
          let planKey: PaidPlanKey | null = null;

          if (plan.tier === "creator_pro") {
            priceLabel = annual ? "$59" : "$7";
            periodLabel = annual ? "/ year" : "/ month";
            planKey = annual ? "creator_pro_yearly" : "creator_pro_monthly";
          } else if (plan.tier === "event_pass") {
            priceLabel = "$29";
            periodLabel = "one-time";
            planKey = "event_pass";
          } else if (plan.tier === "school_district") {
            priceLabel = "$249";
            periodLabel = "/ year";
            planKey = "school_district_yearly";
          }

          const isPopular = plan.tier === "creator_pro";

          return (
            <div
              key={plan.tier}
              className={`flex flex-col justify-between rounded-2xl border bg-white p-6 shadow-sm ${
                isPopular ? "border-brand ring-2 ring-brand/15" : "border-gray-200"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-gray-900">
                    {plan.name}
                  </h2>
                  {isPopular && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-semibold text-brand">
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      Best value
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-gray-600">{plan.tagline}</p>

                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-bold text-gray-900">{priceLabel}</span>
                  <span className="text-sm text-gray-500">{periodLabel}</span>
                </div>

                <ul className="mt-5 space-y-2.5 text-sm text-gray-700">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-hidden="true" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6">
                {nativeApp ? (
                  planKey ? (
                    <p className="rounded-xl bg-gray-50 px-3 py-2.5 text-center text-xs text-gray-600">
                      Plans and educator licenses are managed on your account via a web browser.
                    </p>
                  ) : null
                ) : planKey ? (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => startCheckout(planKey)}
                    className={`min-h-11 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
                      isPopular
                        ? "bg-brand text-white hover:bg-brand-dark"
                        : "border border-gray-300 bg-white text-gray-900 hover:bg-gray-50"
                    }`}
                  >
                    {busy === planKey
                      ? "Redirecting..."
                      : plan.tier === "event_pass"
                        ? "Buy Event Pass"
                        : "Upgrade"}
                  </button>
                ) : (
                  <a
                    href="/register"
                    className="flex min-h-11 w-full items-center justify-center rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-100"
                  >
                    Start Free
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
