"use client";

import { useCallback, useEffect, useState } from "react";
import { Award } from "lucide-react";
import { postJson } from "@/app/login/auth-client";

interface StandingRow {
  rank: number;
  user_id: string;
  is_self: boolean;
  display_name: string;
  points: number;
}

interface LeagueState {
  enabled: true;
  eligible: boolean;
  opted_in: boolean;
  tier: { id: string; label: string } | null;
  my_points?: number;
  standings: StandingRow[];
}

export function LeaguePanel() {
  const [state, setState] = useState<LeagueState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/leagues");
      if (!res.ok) return;
      const data = (await res.json()) as { enabled?: boolean } & Partial<LeagueState>;
      if (data.enabled) {
        setState({
          enabled: true,
          eligible: Boolean(data.eligible),
          opted_in: Boolean(data.opted_in),
          tier: data.tier ?? null,
          my_points: data.my_points ?? 0,
          standings: data.standings ?? [],
        });
      }
    } catch {
      // Leave hidden if unavailable.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/leagues")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ({ enabled?: boolean } & Partial<LeagueState>) | null) => {
        if (!cancelled && data?.enabled) {
          setState({
            enabled: true,
            eligible: Boolean(data.eligible),
            opted_in: Boolean(data.opted_in),
            tier: data.tier ?? null,
            my_points: data.my_points ?? 0,
            standings: data.standings ?? [],
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state || !state.eligible) return null;

  async function toggleOptIn(nextOptIn: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    const res = await postJson(
      "/api/v1/leagues",
      { opted_in: nextOptIn },
      "Couldn't update league preference. Please try again."
    );
    if (!res.ok) {
      setError(res.error);
      setBusy(false);
      return;
    }
    await load();
    setBusy(false);
  }

  return (
    <section
      aria-labelledby="league-heading"
      className="mb-6 rounded-2xl border border-themed-border bg-surface p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-brand" />
          <h2 id="league-heading" className="font-[family-name:var(--font-display)] font-semibold text-themed-text">
            Friendly Leagues (opt-in)
          </h2>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => toggleOptIn(!state.opted_in)}
          className="min-h-11 rounded-xl border border-themed-border bg-surface px-4 py-2 text-xs font-semibold text-themed-text hover:bg-themed-bg disabled:opacity-50"
        >
          {busy ? "Saving..." : state.opted_in ? "Leave league" : "Join friendly league"}
        </button>
      </div>

      <p className="text-sm text-themed-muted">
        {state.opted_in && state.tier
          ? `You're in the ${state.tier.label} tier (${state.my_points ?? 0} pts over the last 30 days).`
          : "Opt in to compare your 30-day points with other explorers in your tier. You can leave anytime."}
      </p>

      {error && (
        <p role="alert" className="text-xs font-medium text-[var(--color-error)]">
          {error}
        </p>
      )}

      {state.opted_in && state.standings.length > 0 && (
        <ol className="divide-y divide-themed-border rounded-xl border border-themed-border bg-themed-bg/40">
          {state.standings.slice(0, 15).map((row) => (
            <li
              key={row.user_id}
              className={`flex items-center justify-between px-3 py-2 text-sm ${
                row.is_self ? "font-semibold text-brand" : "text-themed-text"
              }`}
            >
              <span>
                #{row.rank} · {row.display_name}
              </span>
              <span className="tabular-nums text-xs text-themed-muted">{row.points} pts</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
