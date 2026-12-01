"use client";

import { useEffect, useState } from "react";
import { Moon } from "lucide-react";
import { sunsetPassedDuring } from "@/lib/play/daylight";
import { SUNSET_BANNER_TEXT } from "@/lib/play/safety";

interface SunsetBannerProps {
  /** Where sunset is computed: a stop's coordinates already on the device, or the hunt's center. */
  point: { lat: number; lng: number } | null;
  /** When the session began (ISO). Without it, when this screen opened. */
  startedAt: string | null;
  /** The play session (or hunt), so the banner shows once per session. */
  sessionKey: string;
}

/** How often the banner checks the sun while the screen is open. */
const CHECK_EVERY_MS = 60_000;

function storageKey(sessionKey: string): string {
  return `findamine:sunset-banner:${sessionKey}`;
}

function readSeen(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeSeen(key: string): void {
  try {
    localStorage.setItem(key, "1");
  } catch {
    // Dismissed for this page only.
  }
}

/**
 * "Getting dark" (plan 8.6): a one-time banner once the sun sets during the
 * session. Sunset is computed here, on the device, from coordinates the play
 * screen already has (lib/play/daylight), so no location is sent anywhere.
 * A session that began after dark was told so in the briefing and gets no
 * banner. Dismissed, it does not come back this session.
 */
export function SunsetBanner({ point, startedAt, sessionKey }: SunsetBannerProps) {
  const key = storageKey(sessionKey);
  const [openedAt] = useState(() => Date.now());
  const [now, setNow] = useState(openedAt);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  // Check again every minute, and when the player comes back to the app (a
  // timer does not run while the phone sleeps).
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    const timer = setInterval(tick, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!point || dismissedKey === key || readSeen(key)) return null;
  const parsed = startedAt ? Date.parse(startedAt) : Number.NaN;
  const began = Number.isFinite(parsed) ? parsed : openedAt;
  if (!sunsetPassedDuring(point.lat, point.lng, new Date(began), new Date(now))) return null;

  return (
    <div className="fixed inset-x-4 top-[calc(76px+env(safe-area-inset-top))] z-[56] mx-auto max-w-md">
      <div role="status" className="flex items-center gap-3 rounded-2xl bg-white py-2.5 pl-4 pr-2 text-ink shadow-raised">
        <Moon aria-hidden="true" className="h-6 w-6 shrink-0 text-link" />
        <p className="min-w-0 flex-1 py-1 text-base font-semibold leading-snug">{SUNSET_BANNER_TEXT}</p>
        <button
          type="button"
          onClick={() => {
            writeSeen(key);
            setDismissedKey(key);
          }}
          className="inline-flex min-h-12 shrink-0 items-center rounded-xl px-3 text-base font-bold text-link transition-colors hover:bg-sky-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          OK
        </button>
      </div>
    </div>
  );
}
