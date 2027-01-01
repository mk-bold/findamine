"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useGoogleMaps } from "@/components/maps/use-google-maps";
import { newHuntBody, START_FULL_FORM_PATH, workspacePath } from "@/lib/hunts/workspace/defaults";
import { findPlace } from "./find-place";

export interface DraftSummary {
  id: string;
  title: string;
  /** e.g. "4 stops · edited yesterday" */
  detail: string;
}

/** The one question a hunt starts with. Everything else has a default, changeable in the workspace's Settings. */
export default function StartHunt({ drafts }: { drafts: readonly DraftSummary[] }) {
  const router = useRouter();
  const { isLoaded, unavailableReason } = useGoogleMaps();
  const [where, setWhere] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Offered once a search has failed: the map can be moved by hand.
  const [canSkip, setCanSkip] = useState(false);

  const create = async (center: { lat: number; lng: number } | null) => {
    setBusy(true);
    const res = await fetch("/api/v1/hunts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newHuntBody(center)),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data?.hunt?.id) return router.push(workspacePath(data.hunt.id));
    setBusy(false);
    setError(data?.error || "Couldn't start your hunt. Check your connection and try again.");
  };

  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const place = where.trim();
    if (!place) return setError("Type a campus, park or address first.");
    setError("");
    if (!isLoaded) {
      setCanSkip(true);
      return setError(unavailableReason ?? "The map is still loading. Try again in a moment.");
    }
    setBusy(true);
    const found = await findPlace(place);
    if (found.ok) return create(found);
    setBusy(false);
    setCanSkip(true);
    setError(found.error);
  };

  return (
    <main className="mx-auto flex max-w-[960px] flex-col gap-12 px-5 py-10 text-themed-text md:py-14">
      <form onSubmit={start} noValidate className="flex flex-col gap-5">
        <h1 className="m-0 font-[family-name:var(--font-display)] text-[32px] font-semibold leading-[1.15] md:text-[40px]">Where does your hunt happen?</h1>
        <div className="flex flex-wrap gap-3">
          <label htmlFor="hunt-where" className="sr-only">Place, campus or address</label>
          <input
            id="hunt-where"
            value={where}
            placeholder="A campus, park or address"
            autoComplete="off"
            enterKeyHint="go"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "hunt-where-error" : undefined}
            onChange={(e) => setWhere(e.target.value)}
            className="min-h-[60px] min-w-0 flex-1 basis-80 rounded-2xl border-2 border-ink bg-surface px-5 text-[19px] placeholder:text-themed-muted"
          />
          <Button type="submit" size="lg" disabled={busy} className="min-h-[60px] grow sm:grow-0">{busy ? "Opening…" : "Open the map"}</Button>
        </div>
        {error && (
          <div role="alert" id="hunt-where-error" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-base font-medium text-brand-dark">
            <span>{error}</span>
            {canSkip && !busy && (
              <button type="button" onClick={() => void create(null)} className="min-h-11 rounded-xl px-2 font-semibold text-link underline">
                Start without a place
              </button>
            )}
          </div>
        )}
        <p className="m-0 max-w-[60ch] text-base leading-relaxed text-themed-muted">
          That&apos;s all you need to begin. Drop pins on the map and write as you go. Audience, teams and clue order start with sensible defaults, and you can change them any time before you submit.
        </p>
      </form>

      {drafts.length > 0 && (
        <section aria-labelledby="drafts-title" className="flex flex-col gap-1 border-t border-themed-border pt-7">
          <h2 id="drafts-title" className="m-0 mb-2 text-lg font-bold">Pick up where you left off</h2>
          <ul className="m-0 list-none p-0">
            {drafts.map((d) => (
              <li key={d.id} className="border-b border-divider">
                <Link href={workspacePath(d.id)} className="flex min-h-[60px] flex-wrap items-center gap-x-4 gap-y-1 py-3 text-themed-text no-underline hover:bg-themed-text/5">
                  <span className="min-w-0 flex-1 basis-60 break-words text-[17px] font-semibold">{d.title}</span>
                  <span className="text-[15px] text-themed-muted">{d.detail}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="m-0 text-[15px] text-themed-muted">
        Prefer to choose every setting first?{" "}
        <Link href={START_FULL_FORM_PATH} className="inline-flex min-h-11 items-center font-semibold text-link underline">Use the full form</Link>
      </p>
    </main>
  );
}
