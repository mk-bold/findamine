"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createRefreshScheduler, type RefreshScheduler, type RefreshTiming } from "@/lib/social/refresh-scheduler";
import type { WeekBoard } from "@/lib/social/weekly-boards";

/** A week moves slowly: once a minute, and on coming back to the page. */
const TIMING: RefreshTiming = {
  pollIntervalMs: 60_000,
  pollJitterMs: 10_000,
  pingDelayMs: 0,
  pingJitterMs: 0,
  minGapMs: 5_000,
};
const FETCH_TIMEOUT_MS = 10_000;

export type WeekBoardState =
  | { status: "loading" }
  | { status: "failed" }
  /** The board doesn't exist for this viewer: switched off, left the group. */
  | { status: "unavailable" }
  | { status: "ready"; board: WeekBoard; loadedAt: number };

async function fetchBoard(query: string): Promise<WeekBoardState> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`/api/v1/leaderboard/weekly?${query}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (res.status === 403 || res.status === 404) return { status: "unavailable" };
    if (!res.ok) return { status: "failed" };
    return { status: "ready", board: (await res.json()).data as WeekBoard, loadedAt: Date.now() };
  } catch {
    return { status: "failed" };
  } finally {
    clearTimeout(timeout);
  }
}

/** Keeps one weekly board up to date while it is on screen. A failed refresh keeps the last good one. */
export function useWeekBoard(query: string): { state: WeekBoardState; retry: () => void } {
  const [loaded, setLoaded] = useState<{ query: string; state: WeekBoardState } | null>(null);
  const scheduler = useRef<RefreshScheduler | null>(null);

  useEffect(() => {
    let active = true;
    const current = createRefreshScheduler({
      timing: TIMING,
      refresh: async () => {
        const next = await fetchBoard(query);
        if (!active) return;
        setLoaded((prev) =>
          next.status === "failed" && prev?.query === query && prev.state.status === "ready"
            ? prev
            : { query, state: next }
        );
      },
    });
    scheduler.current = current;
    const onVisibility = () => current.setVisible(document.visibilityState === "visible");
    const onStale = () => current.refreshNow();
    current.start(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onStale);
    window.addEventListener("online", onStale);
    return () => {
      active = false;
      current.stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onStale);
      window.removeEventListener("online", onStale);
    };
  }, [query]);

  const retry = useCallback(() => {
    setLoaded(null);
    scheduler.current?.refreshNow();
  }, []);

  return { state: loaded?.query === query ? loaded.state : { status: "loading" }, retry };
}
