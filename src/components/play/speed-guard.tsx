"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Car } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SPEED_GUARD_COPY, SPEED_PASSENGER_TTL_MS, type SafetyEventType } from "@/lib/play/safety";

interface SpeedGuardProps {
  /** True while actively playing a hunt (any play screen, not just navigation). */
  active: boolean;
  /** use-geo-tracking's speed check has tripped (lib/play/safety watchSpeed). */
  vehicle: boolean;
  huntId: string | undefined;
  /** The play session, so "I'm a passenger" holds for SPEED_PASSENGER_TTL_MS. */
  sessionId: string | null;
}

/** Where "Pause" goes: the same place as the play screen's Pause button. */
const PAUSE_HREF = "/dashboard";

function passengerKey(huntId: string | undefined, sessionId: string | null): string {
  return `findamine:speed-passenger:${sessionId ?? huntId ?? "unknown"}`;
}

export function readPassengerExpiry(key: string, nowMs: number = Date.now()): number | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const expiresAt = Number(raw);
    if (!Number.isFinite(expiresAt) || expiresAt <= nowMs) {
      localStorage.removeItem(key);
      return null;
    }
    return expiresAt;
  } catch {
    return null; // private mode or blocked storage: ask again next time
  }
}

export function writePassengerExpiry(key: string, nowMs: number = Date.now()): number {
  const expiresAt = nowMs + SPEED_PASSENGER_TTL_MS;
  try {
    localStorage.setItem(key, String(expiresAt));
  } catch {
    // The answer still holds in state until the TTL expires or page reloads.
  }
  return expiresAt;
}

/** Records the tap in the session (POST /safety-event). Fire and forget: play never waits on it. */
function recordTap(huntId: string | undefined, type: SafetyEventType): void {
  if (!huntId) return;
  fetch(`/api/v1/play/${huntId}/safety-event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type }),
    // "Pause" leaves the page right away; keepalive lets the request finish.
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * "Moving too fast" (plan 8.6). On any active play screen, while the phone
 * has been above about 25 km/h for more than 10 seconds, this covers the
 * screen until they answer. "I'm a passenger" lets them carry on for 30
 * minutes before asking again; "Pause" leaves play. Either tap is recorded in
 * the session. The speed itself never leaves the device.
 */
export function SpeedGuard(props: SpeedGuardProps) {
  const storageKey = passengerKey(props.huntId, props.sessionId);
  return <SpeedGuardInner key={storageKey} storageKey={storageKey} {...props} />;
}

function SpeedGuardInner({
  storageKey,
  active,
  vehicle,
  huntId,
}: SpeedGuardProps & { storageKey: string }) {
  const router = useRouter();
  const [passengerExpiresAt, setPassengerExpiresAt] = useState<number | null>(() => readPassengerExpiry(storageKey));
  const [covering, setCovering] = useState(false);
  const messageRef = useRef<HTMLHeadingElement>(null);

  const passenger = passengerExpiresAt !== null;
  // Once up, it stays up until the player answers, even if the car slows at a light.
  if (active && vehicle && !passenger && !covering) setCovering(true);

  useEffect(() => {
    if (covering) messageRef.current?.focus();
  }, [covering]);

  // Clear the passenger suppression once its 30-minute window expires.
  useEffect(() => {
    if (!passengerExpiresAt) return;
    const remaining = Math.max(0, passengerExpiresAt - Date.now());
    const timer = setTimeout(() => {
      setPassengerExpiresAt(readPassengerExpiry(storageKey));
    }, remaining + 50);
    return () => clearTimeout(timer);
  }, [storageKey, passengerExpiresAt]);

  if (!covering) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="speed-guard-message"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/80 px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-[24px] bg-white p-6 text-center text-ink shadow-[0_8px_24px_rgb(28_36_48/0.16)]">
        <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-[#FFF6E5]">
          <Car aria-hidden="true" className="h-7 w-7 text-[#B54708]" />
        </span>
        <h2
          id="speed-guard-message"
          ref={messageRef}
          tabIndex={-1}
          className="mb-6 font-[family-name:var(--font-display)] text-[22px] font-semibold leading-tight focus:outline-none"
        >
          {SPEED_GUARD_COPY.message}
        </h2>
        <div className="flex flex-col gap-2">
          <Button
            size="lg"
            block
            onClick={() => {
              const expiresAt = writePassengerExpiry(storageKey);
              setPassengerExpiresAt(expiresAt);
              setCovering(false);
              recordTap(huntId, "speed_passenger");
            }}
          >
            {SPEED_GUARD_COPY.passenger}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            block
            onClick={() => {
              recordTap(huntId, "speed_pause");
              router.push(PAUSE_HREF);
            }}
          >
            {SPEED_GUARD_COPY.pause}
          </Button>
        </div>
      </div>
    </div>
  );
}
