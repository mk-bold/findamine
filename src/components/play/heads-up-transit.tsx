"use client";

import { Eye, Map as MapIcon, Navigation2, Volume2, VolumeX } from "lucide-react";
import { bearingDegrees, compassWord, heatDisplay, splitDistanceLabel, type LatLng } from "@/lib/play/proximity";
import type { GpsStatus, HotCold } from "@/lib/play/play-types";

interface HeadsUpToggleButtonProps {
  onEnable: () => void;
}

/**
 * Single 44px+ entry pill shown during normal navigation so players can switch
 * into zero-clutter Audio/Haptic Heads-Up Transit with one tap.
 */
export function HeadsUpToggleButton({ onEnable }: HeadsUpToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onEnable}
      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-ink/15 bg-white/95 px-4 py-2.5 text-sm font-bold text-ink shadow-sm backdrop-blur transition duration-100 active:scale-[0.98] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      <Eye className="h-4 w-4 text-juniper-deep" aria-hidden="true" />
      <span>Heads-Up Transit (Audio + Haptic)</span>
    </button>
  );
}

interface HeadsUpTransitOverlayProps {
  stopNumber: number;
  totalStops: number;
  hotCold: HotCold | null;
  gpsStatus: GpsStatus;
  userPos: LatLng | null;
  target: LatLng | null;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onExit: () => void;
}

/**
 * Ultra-Light Heads-Up Outdoor Transit Screen (Item 1 / Priority #2 RCT):
 * Strips map clutter, sprite studio, chat, and point counters while walking,
 * leaving only high-contrast distance, bearing, heat state, and audio/haptic controls.
 */
export function HeadsUpTransitOverlay({
  stopNumber,
  totalStops,
  hotCold,
  gpsStatus,
  userPos,
  target,
  audioEnabled,
  onToggleAudio,
  onExit,
}: HeadsUpTransitOverlayProps) {
  const heat = heatDisplay(hotCold?.zone, hotCold?.markerPercent);
  const bearing = userPos && target ? bearingDegrees(userPos, target) : null;
  const distance = hotCold ? splitDistanceLabel(hotCold.distanceLabel) : null;
  const waiting = gpsStatus !== "active";

  return (
    <section
      aria-label="Heads-up outdoor transit"
      className="fixed inset-0 z-30 flex flex-col justify-between bg-ink px-6 pt-[calc(24px+env(safe-area-inset-top))] pb-[calc(28px+env(safe-area-inset-bottom))] text-white"
    >
      {/* Top 25%: strictly read-only progress state (FM-02) */}
      <div className="flex items-center justify-center">
        <span className="inline-flex min-h-[36px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-bold uppercase tracking-wider text-white/90">
          Eyes Up &middot; Stop {stopNumber} of {totalStops}
        </span>
      </div>

      <div className="mx-auto flex max-w-sm flex-col items-center text-center">
        <div className="mb-6 flex h-32 w-32 items-center justify-center rounded-full border-2 border-white/25 bg-white/10">
          {bearing != null ? (
            <Navigation2
              className="h-14 w-14 text-sunlit transition-transform duration-500 ease-out motion-reduce:transition-none"
              fill="currentColor"
              style={{ transform: `rotate(${Math.round(bearing)}deg)` }}
              aria-hidden="true"
            />
          ) : (
            <Eye className="h-12 w-12 text-white/80" aria-hidden="true" />
          )}
        </div>

        {distance ? (
          <p className="font-[family-name:var(--font-display)] text-[72px] font-bold leading-none tabular-nums">
            {distance.value}
            {distance.unit && <span className="ml-1.5 text-[30px] font-semibold text-white/80">{distance.unit}</span>}
          </p>
        ) : (
          <p className="text-2xl font-bold">{waiting ? "Finding GPS…" : "Keep walking"}</p>
        )}

        <p role="status" aria-live="polite" className="mt-4 text-xl font-bold text-sunlit">
          {heat?.label ?? "Pocket audio & haptics active"}
          {bearing != null ? ` · Head ${compassWord(bearing)}` : ""}
        </p>
        <p className="mt-2 max-w-xs text-sm leading-relaxed text-white/75">
          Keep your phone lowered and watch your surroundings. Chimes and gentle taps signal when you get closer.
        </p>
      </div>

      {/* Lower 45% one-thumb action zone with >=44px targets and >=8pt gap (FM-02, FM-03) */}
      <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
        <button
          type="button"
          onClick={onToggleAudio}
          className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl bg-white px-5 text-base font-bold text-ink shadow-sm transition duration-100 active:scale-[0.98] hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {audioEnabled ? (
            <>
              <Volume2 className="h-5 w-5 text-juniper-deep" aria-hidden="true" />
              <span>Audio &amp; Voice Cues: On</span>
            </>
          ) : (
            <>
              <VolumeX className="h-5 w-5 text-ink/60" aria-hidden="true" />
              <span>Audio &amp; Voice Cues: Muted</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-5 text-sm font-bold text-white transition duration-100 active:scale-[0.98] hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <MapIcon className="h-4 w-4" aria-hidden="true" />
          <span>Show Map</span>
        </button>
      </div>
    </section>
  );
}
