/**
 * The fresh GPS fix behind the "I'm here" tap.
 *
 * The platform is asked to answer within FIX_TIMEOUT_MS. That limit is the
 * platform's to keep: it does not count time spent on a permission prompt, and
 * it only helps if the platform calls back at all. So we also stop waiting
 * ourselves a little after it. The player is then offered the photo check-in
 * instead of a button left on "Checking in…".
 */

import { getCurrentLocation, locationSupported } from "@/lib/native/geolocation";
import type { UserPosition } from "@/lib/play/use-geo-tracking";
import type { LocationConsent } from "@/lib/play/play-types";

/** How long the platform is given to produce a fix. */
export const FIX_TIMEOUT_MS = 10_000;
/** How long past that we keep waiting before giving up ourselves. */
export const FIX_GRACE_MS = 2_000;

/** Settles like `work`, or with null once `ms` has passed without an answer. */
function giveUpAfter<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * A fresh, high-accuracy fix for the tap, or null. No fallback to the last
 * tracked position: it may be from before the player walked away. Null sends
 * the player to the photo check-in instead.
 */
export async function freshPosition(consent: LocationConsent): Promise<UserPosition | null> {
  // Without consent from the primer, asking now would raise the OS prompt cold.
  if (consent !== "granted" || !locationSupported()) return null;
  try {
    const fix = await giveUpAfter(
      getCurrentLocation({ enableHighAccuracy: true, maximumAge: 0, timeout: FIX_TIMEOUT_MS }),
      FIX_TIMEOUT_MS + FIX_GRACE_MS
    );
    return fix ? { lat: fix.latitude, lng: fix.longitude, accuracy: fix.accuracy } : null;
  } catch {
    return null;
  }
}
