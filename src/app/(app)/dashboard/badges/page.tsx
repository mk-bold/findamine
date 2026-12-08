"use client";

/* eslint-disable @next/next/no-img-element -- badge icons come from storage with arbitrary sizes */
import { useState, useEffect } from "react";
import Link from "next/link";
import { Award, Lock, Star } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { earnedLabel, groupBadges, type BadgeFilter, type BadgeProgress } from "./badge-groups";

const FILTERS: readonly BadgeFilter[] = ["all", "earned", "locked"];

/** Round badge art. A locked badge is greyed and carries a small lock. */
function BadgeArt({ badge, size }: { badge: BadgeProgress; size: "tile" | "sheet" }) {
  const box = size === "sheet" ? "h-24 w-24" : "h-16 w-16";
  const art = size === "sheet" ? "h-16 w-16" : "h-10 w-10";
  return (
    <span
      className={`relative flex ${box} shrink-0 items-center justify-center rounded-full ${
        badge.earned ? "bg-brand-light text-brand-dark" : "border border-themed-border bg-surface text-themed-muted"
      }`}
    >
      {badge.icon_url ? (
        <img
          src={badge.icon_url}
          alt=""
          width={64}
          height={64}
          loading="lazy"
          decoding="async"
          className={`${art} ${badge.earned ? "" : "opacity-50 grayscale"}`}
        />
      ) : (
        <Star className={size === "sheet" ? "h-10 w-10" : "h-7 w-7"} aria-hidden="true" />
      )}
      {!badge.earned && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-themed-border bg-themed-bg text-themed-muted">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}

export default function BadgesPage() {
  const [badges, setBadges] = useState<BadgeProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<BadgeFilter>("all");
  const [open, setOpen] = useState<BadgeProgress | null>(null);

  useEffect(() => {
    async function load() {
      const res = await fetch("/api/v1/gamification/badges/progress");
      if (res.ok) {
        const data = await res.json();
        setBadges(data.badges || []);
      }
      setLoading(false);
    }
    load();
  }, []);

  const earnedCount = badges.filter((b) => b.earned).length;
  const groups = groupBadges(badges, filter);

  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <Link href="/dashboard" className="inline-flex min-h-11 items-center text-sm font-medium text-link hover:text-link-dark hover:underline">
        &larr; Dashboard
      </Link>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <h1 className="flex items-center gap-2 text-balance font-[family-name:var(--font-display)] text-3xl font-bold text-themed-text">
            <Award className="h-7 w-7 text-brand-dark" aria-hidden="true" />
            My Badges
          </h1>
          <p className="mt-1 text-base tabular-nums text-themed-muted">
            {earnedCount} of {badges.length} earned
          </p>
          {!loading && badges.length > 0 && (
            <div
              role="progressbar"
              aria-label="Badges earned"
              aria-valuemin={0}
              aria-valuemax={badges.length}
              aria-valuenow={earnedCount}
              className="mt-2 h-2 max-w-xs overflow-hidden rounded-full bg-themed-border"
            >
              <div className="h-full rounded-full bg-juniper" style={{ width: `${(100 * earnedCount) / badges.length}%` }} />
            </div>
          )}
        </div>
        <div role="group" aria-label="Filter badges" className="flex overflow-hidden rounded-lg border border-themed-border bg-surface text-sm">
          {FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`min-h-11 px-4 font-medium capitalize transition-colors ${
                filter === f ? "bg-themed-text text-surface" : "text-themed-muted hover:bg-themed-bg hover:text-themed-text"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </header>

      {loading ? (
        <div className="fm-shimmer grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-4 md:grid-cols-6" aria-hidden="true">
          {[...Array(9)].map((_, i) => (
            <div key={i} className="flex flex-col items-center gap-2">
              <div className="h-16 w-16 rounded-full bg-themed-border" />
              <div className="h-3.5 w-16 rounded bg-themed-border" />
            </div>
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-themed-border p-12 text-center">
          <Lock className="mx-auto mb-3 h-8 w-8 text-themed-muted" aria-hidden="true" />
          <p className="font-[family-name:var(--font-display)] text-base font-semibold text-themed-text">
            {filter === "earned" ? "No badges earned yet" : "No badges to show"}
          </p>
          <p className="mt-1 font-[family-name:var(--font-handwritten)] text-lg text-themed-muted">
            {filter === "locked" && badges.length > 0 ? "You earned every one!" : "Keep exploring to unlock achievements!"}
          </p>
        </div>
      ) : (
        <>
          <p className="mb-5 text-sm text-themed-muted">Tap a badge to see how to earn it.</p>
          {groups.map((group) => (
            <section key={group.category} aria-labelledby={`badges-${group.category}`} className="mb-8">
              <div className="mb-3 flex items-baseline justify-between gap-3 border-b border-themed-border pb-2">
                <h2 id={`badges-${group.category}`} className="font-[family-name:var(--font-display)] text-lg font-semibold text-themed-text">
                  {group.label}
                </h2>
                <p className="text-sm tabular-nums text-themed-muted">
                  {group.earned} of {group.total}
                </p>
              </div>
              <ul className="m-0 grid list-none grid-cols-3 gap-x-2 gap-y-4 p-0 sm:grid-cols-4 md:grid-cols-6">
                {group.badges.map((badge) => (
                  <li key={badge.id}>
                    <button
                      type="button"
                      onClick={() => setOpen(badge)}
                      aria-label={`${badge.name}, ${badge.earned ? "earned" : "not earned yet"}`}
                      className="flex min-h-11 w-full flex-col items-center gap-2 rounded-xl px-1 py-2 text-center transition-colors hover:bg-themed-text/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <BadgeArt badge={badge} size="tile" />
                      <span
                        className={`line-clamp-2 text-sm font-semibold leading-tight ${
                          badge.earned ? "text-themed-text" : "text-themed-muted"
                        }`}
                      >
                        {badge.name}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      <BottomSheet
        open={open !== null}
        label={open?.name ?? "Badge"}
        onClose={() => setOpen(null)}
        top="auto"
        className="mx-auto max-w-md items-center text-center"
      >
        {open && (
          <>
            <BadgeArt badge={open} size="sheet" />
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-themed-text">{open.name}</h2>
              <p className={`mt-1 text-sm font-semibold ${open.earned ? "text-secondary" : "text-themed-muted"}`}>
                {open.earned ? earnedLabel(open.earned_at) || "Earned" : "Not earned yet"}
              </p>
            </div>
            <p className="text-base text-themed-text">{open.description}</p>
            <Button variant="secondary" block onClick={() => setOpen(null)}>
              Close
            </Button>
          </>
        )}
      </BottomSheet>
    </main>
  );
}
