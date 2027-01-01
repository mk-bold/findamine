"use client";

import { useEffect, useState } from "react";
import type { Point } from "@/lib/hunts/walk";
import { locationSupported, watchLocation, type LocationErrorKind } from "@/lib/native/geolocation";

export type Position = Point & { accuracy: number | null; at: number };

/** The phone's position while `on`. It stays on the phone until a button sends it. */
export function usePosition(on: boolean): { position: Position | null; trouble: LocationErrorKind | null } {
  const [position, setPosition] = useState<Position | null>(null);
  const [trouble, setTrouble] = useState<LocationErrorKind | null>(null);
  useEffect(() => {
    if (!on) return;
    return watchLocation(
      (fix) => {
        setPosition({ lat: fix.latitude, lng: fix.longitude, accuracy: fix.accuracy, at: Date.now() });
        setTrouble(null);
      },
      // A gap in the signal passes by itself; being refused doesn't.
      setTrouble,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 }
    );
  }, [on]);
  return { position, trouble: on && !locationSupported() ? "unavailable" : trouble };
}
