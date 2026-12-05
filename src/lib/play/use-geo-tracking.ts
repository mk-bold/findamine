"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { locationSupported, watchLocation, type LocationFix } from "@/lib/native/geolocation";
import { safeFetch } from "@/lib/play/play-api";
import { heatLevel } from "@/lib/native/haptics";
import { arriveDelayMs, isMeaningfulFix, type Fix } from "@/lib/play/geo-filter";
import {
  clearLegStart,
  isVagueFix,
  legStartAfterReply,
  legStartToSend,
  loadLegStart,
  saveLegStart,
} from "@/lib/play/leg-start";
import type { Find, GpsStatus, HotCold, LocationConsent, StopStep } from "@/lib/play/play-types";
import {
  DERIVED_SPEED_MAX_GAP_MS,
  DERIVED_SPEED_MIN_GAP_MS,
  SPEED_WATCH_IDLE,
  derivedSpeed,
  watchSpeed,
  type TimedFix,
} from "@/lib/play/safety";

export interface UserPosition {
  lat: number;
  lng: number;
  /** Metres, when the platform reports it. */
  accuracy: number | null;
}

interface GeoTrackingInput {
  huntId: string | string[] | undefined;
  step: StopStep;
  currentFind: Find | undefined;
  locationConsent: LocationConsent;
  /**
   * False on Hard hunts (lib/play/navigation-help): the position is still
   * watched, so GPS status and "I'm here" work, but no fix is sent to the
   * server. There is no meter to feed, and arrival is by tapping "I'm here".
   */
  sendFixes?: boolean;
  /** A hot/cold reading came back from the arrive endpoint. */
  onHotCold: (hotCold: HotCold) => void;
  /** The server says the player is inside the stop's radius. */
  onArrived: () => void;
}

export interface GeoTracking {
  gpsStatus: GpsStatus;
  setGpsStatus: Dispatch<SetStateAction<GpsStatus>>;
  userPos: UserPosition | null;
  /**
   * The newest speed reading while navigating, in metres per second
   * (coords.speed when the device reports one, else measured between fixes
   * at least 5 seconds apart). Null when unknown. It stays on the device.
   */
  speed: number | null;
  /**
   * The speed check (plan 8.6) has tripped: above about 25 km/h for more than
   * 10 seconds while navigating (lib/play/safety.ts watchSpeed). Resets when
   * a slow reading arrives or the player leaves the navigate step.
   */
  vehicle: boolean;
}

/** coords.speed when the platform passes it through: metres per second, or null. */
function reportedSpeed(fix: LocationFix): number | null {
  const value = fix.speed;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Watches the player's position during the navigate step and pings the
 * arrive endpoint with each fix. Starts only after the location primer
 * (locationConsent === "granted") so the OS prompt follows an explanation.
 */
export function useGeoTracking({
  huntId,
  step,
  currentFind,
  locationConsent,
  sendFixes = true,
  onHotCold,
  onArrived,
}: GeoTrackingInput): GeoTracking {
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>("waiting");
  const [userPos, setUserPos] = useState<UserPosition | null>(null);
  const [speed, setSpeed] = useState<number | null>(null);
  const [vehicle, setVehicle] = useState(false);
  // Only one arrive request at a time: watchPosition fires faster than the
  // server answers, and parallel in-radius pings could record two arrivals.
  const arriveInFlightRef = useRef(false);
  const callbacksRef = useRef({ onHotCold, onArrived });
  const navStateRef = useRef({ step, sendFixes, findId: currentFind?.id ?? null });

  useEffect(() => {
    callbacksRef.current = { onHotCold, onArrived };
  }, [onHotCold, onArrived]);

  useEffect(() => {
    navStateRef.current = { step, sendFixes, findId: currentFind?.id ?? null };
  }, [step, sendFixes, currentFind?.id]);

  useEffect(() => {
    if (!currentFind) return;
    // Wait for the location primer: the OS prompt must follow an explanation.
    if (locationConsent !== "granted") return;

    if (!locationSupported()) {
      setGpsStatus("unavailable");
      return;
    }

    // Set false on cleanup so a reply that lands after the player has moved on
    // (or left this step) can't push the wrong stop into the challenge.
    let active = true;
    let lastAccepted: Fix | null = null;
    let lastSentAt: number | null = null;
    let nearTarget = false;
    // The zone on screen, sent back so the server can hold it steady while
    // GPS noise wobbles a reading across a zone boundary.
    let lastZone: string | null = null;
    // How far away the walk to this stop began: the meter is scaled to it.
    // Saved on the device so a reload mid-walk doesn't restart the meter.
    const huntKey = String(huntId);
    let legStart = loadLegStart(huntKey, currentFind.id);
    let pending: Fix | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Speed check (plan 8.6): every raw fix counts, before the jitter filter.
    let speedWatch = SPEED_WATCH_IDLE;
    let speedAnchor: TimedFix | null = null;

    const readSpeed = (pos: LocationFix, now: number): number | null => {
      const reported = reportedSpeed(pos);
      if (reported !== null) return reported;
      // No speed from the device: measure it between fixes a few seconds apart.
      const timed: TimedFix = { lat: pos.latitude, lng: pos.longitude, accuracy: pos.accuracy, at: now };
      if (!speedAnchor || now - speedAnchor.at > DERIVED_SPEED_MAX_GAP_MS) {
        speedAnchor = timed;
        return null;
      }
      if (now - speedAnchor.at < DERIVED_SPEED_MIN_GAP_MS) return null;
      const measured = derivedSpeed(speedAnchor, timed);
      speedAnchor = timed;
      return measured;
    };

    const ping = async (fix: Fix) => {
      // One request at a time: parallel in-radius pings could record two arrivals.
      if (arriveInFlightRef.current) {
        pending = fix; // retried when the in-flight one settles
        return;
      }
      arriveInFlightRef.current = true;
      lastSentAt = Date.now();
      const vague = isVagueFix(fix.accuracy);
      const sentLegStart = legStartToSend(legStart, vague);
      try {
        const res = await safeFetch(`/api/v1/play/${huntId}/arrive`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            find_id: currentFind.id,
            latitude: fix.lat,
            longitude: fix.lng,
            accuracy: fix.accuracy,
            ...(sentLegStart !== null ? { leg_start: sentLegStart } : {}),
            ...(lastZone ? { last_zone: lastZone } : {}),
          }),
        });
        const data = await res.json();
        if (!active) return;

        if (data.hot_cold) {
          const nextLegStart = data.arrived ? legStart : legStartAfterReply(legStart, sentLegStart, data.distance, vague);
          if (nextLegStart && nextLegStart !== legStart) {
            legStart = nextLegStart;
            saveLegStart(huntKey, currentFind.id, nextLegStart);
          }
          lastZone = data.hot_cold.zone;
          nearTarget = (heatLevel(data.hot_cold.zone) ?? 0) >= 4;
          callbacksRef.current.onHotCold(data.hot_cold);
        }
        if (data.arrived) {
          // The leg is over: a replay, or walking off and coming back, starts a new one.
          legStart = null;
          clearLegStart(huntKey, currentFind.id);
          callbacksRef.current.onArrived();
        }
      } catch {
        // Network error during GPS ping — don't block navigation. Forget the
        // accepted fix so a stationary player's next fix is sent again.
        lastAccepted = null;
      } finally {
        arriveInFlightRef.current = false;
        if (active && pending) schedule(pending);
      }
    };

    // Sends the newest fix once the throttle window allows, so the last fix
    // before the player stops is never dropped (arrival isn't delayed past it).
    const schedule = (fix: Fix) => {
      pending = fix;
      if (timer) return;
      const delay = arriveDelayMs(lastSentAt, Date.now(), nearTarget);
      timer = setTimeout(() => {
        timer = null;
        const next = pending;
        pending = null;
        if (active && next) void ping(next);
      }, delay);
    };

    // navigator.geolocation on the web, Core Location in the iOS app.
    const stopWatching = watchLocation(
      (pos) => {
        if (!active) return;
        setGpsStatus("active");
        const now = Date.now();
        const reading = readSpeed(pos, now);
        const checked = watchSpeed(speedWatch, reading, now);
        speedWatch = checked.state;
        if (reading !== null) setSpeed(Math.round(reading * 10) / 10);
        setVehicle(checked.vehicle);
        const fix: Fix = { lat: pos.latitude, lng: pos.longitude, accuracy: pos.accuracy };
        // Sub-3 m jitter changes nothing on screen or on the server.
        if (!isMeaningfulFix(lastAccepted, fix)) return;
        lastAccepted = fix;
        setUserPos({ lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy });
        const nav = navStateRef.current;
        if (nav.step === "navigate" && nav.sendFixes && nav.findId === currentFind.id) {
          schedule(fix);
        }
      },
      (kind) => {
        if (active) setGpsStatus(kind);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => {
      active = false;
      pending = null;
      if (timer) clearTimeout(timer);
      stopWatching();
      setSpeed(null);
      setVehicle(false);
    };
  }, [currentFind, huntId, locationConsent]);

  return { gpsStatus, setGpsStatus, userPos, speed, vehicle };
}
