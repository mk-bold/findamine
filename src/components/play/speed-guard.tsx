"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Car } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SPEED_GUARD_COPY, type SafetyEventType } from "@/lib/play/safety";

interface SpeedGuardProps {
  /** The player is on the navigate step: the only step the check runs on. */
  active: boolean;
  /** use-geo-tracking's speed check has tripped (lib/play/safety watchSpeed). */
  vehicle: boolean;
  huntId: string | undefined;
  /** The play session, so "I'm a passenger" lasts for the rest of it. */
  sessionId: string | null;
}

/** Where "Pause" goes: the same place as the play screen's Pause button. */
const PAUSE_HREF = "/dashboard";

function passengerKey(huntId: string | undefined, sessionId: string | null): string {
  return `findamine:speed-passenger:${sessionId ?? huntId ?? "unknown"}`;
}

function readPassenger(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false; // private mode or blocked storage: ask again next time
  }
}

function writePassenger(key: string): void {
  try {
    localStorage.setItem(key, "1");
  } catch {
    // The answer still holds until the page is reloaded.
  }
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
 * "Moving too fast" (plan 8.6). While the player is navigating and the phone
 * has been above about 25 km/h for more than 10 seconds, this covers the
 * screen until they answer. "I'm a passenger" lets them carry on and is not
 * asked again this session; "Pause" leaves play. Either tap is recorded in
 * the session. The speed itself never leaves the device.
 */
export function SpeedGuard({ active, vehicle, huntId, sessionId }: SpeedGuardProps) {
  const router = useRouter();
  const key = passengerKey(huntId, sessionId);
  const [answeredKey, setAnsweredKey] = useState<string | null>(null);
  const [covering, setCovering] = useState(false);
  const messageRef = useRef<HTMLHeadingElement>(null);

  const passenger = answeredKey === key || readPassenger(key);
  // Once up, it stays up until the player answers, even if the car slows at a light.
  if (active && vehicle && !passenger && !covering) setCovering(true);

  useEffect(() => {
    if (covering) messageRef.current?.focus();
  }, [covering]);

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
              writePassenger(key);
              setAnsweredKey(key);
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
