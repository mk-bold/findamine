"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { HttpError, errorMessage, safeFetch } from "@/lib/play/play-api";
import type { CelebrationControls } from "@/lib/play/use-celebration-state";
import type { Find, HuntMetadata, HuntSummaryData, PlaySchedule, StartOptions } from "@/lib/play/play-types";
import { readClueDelivery, type ClueDelivery } from "@/lib/play/clue-delivery";
import { mergeStops, withStartedStop } from "@/lib/play/stop-state";
import { isNavigationHelp, readNavigationHelp, type NavigationHelp } from "@/lib/play/navigation-help";
import { TERMS_VERSION } from "@/lib/constants/legal";
import { NEEDS_FIRST_HUNT_MESSAGE } from "@/lib/hunts/second-hunt";
import {
  BRIEFING_COPY,
  SAFETY_NOTICE_VERSION,
  currentSafetyAck,
  type BriefingFacts,
  type NeedsSafetyAckReply,
  type SafetyAckContext,
  type SafetyAckPayload,
} from "@/lib/play/safety";

/** The safety briefing the start route asked for (plan section 8). */
export interface SafetyBriefingRequest {
  facts: BriefingFacts;
  /** "new_session" before the first clue; "resume" when the last tap is over 12 hours old. */
  context: SafetyAckContext;
}

/** What the start route is sent: the player's choices so far, kept across the briefing. */
type StartRequest = StartOptions & { safety_ack?: SafetyAckPayload };

export interface FinishOptions {
  findsCompleted: number;
  totalFinds: number;
  hideScores: boolean;
}

export interface PlaySession {
  finds: Find[];
  /**
   * Reloads the stops from the server: which stop is open next, and its
   * primer. Details of stops the player hasn't started never come with it.
   */
  refreshStops: () => Promise<void>;
  /** Puts the details the server released at "I'm ready" into the list. */
  applyStartedStop: (stop: Find) => void;
  huntMeta: HuntMetadata;
  /** How this hunt hands out clues. */
  delivery: ClueDelivery;
  /**
   * The hunt's difficulty: which navigation aids the play screen shows. The
   * server enforces it (a Medium or Hard stop arrives without coordinates);
   * this only decides what to draw.
   */
  navigationHelp: NavigationHelp;
  /** all_at_once: the list of open clues, where the player picks one. */
  /**
   * Scheduled hunts (issue #14): the hunt's window and next release, as of the
   * last time the stops were loaded. Null on a play-anytime hunt.
   */
  schedule: PlaySchedule | null;
  /** The server's clock minus this device's, in ms: add it to Date.now() for countdowns. */
  clockOffsetMs: number;
  clueBoardOpen: boolean;
  setClueBoardOpen: Dispatch<SetStateAction<boolean>>;
  currentIndex: number;
  setCurrentIndex: Dispatch<SetStateAction<number>>;
  completedFinds: Set<string>;
  setCompletedFinds: Dispatch<SetStateAction<Set<string>>>;
  sessionScore: number;
  setSessionScore: Dispatch<SetStateAction<number>>;
  loading: boolean;
  loadError: string | null;
  needsCodename: boolean;
  codenameError: string | null;
  /**
   * The Getaway before the player has finished another hunt (lib/hunts/second-hunt):
   * the server's explanation. Null otherwise.
   */
  needsFirstHunt: string | null;
  huntComplete: boolean;
  huntSummary: HuntSummaryData | null;
  loadHunt: (startOptions?: StartOptions) => Promise<void>;
  finishHunt: (opts: FinishOptions) => Promise<void>;
  /**
   * The server wants the safety briefing tapped before it starts (or resumes)
   * the session. The page shows HuntSafetyBriefing while this is set.
   */
  safetyBriefing: SafetyBriefingRequest | null;
  /** The briefing's main button: sends the start request again with the acknowledgement. */
  acceptSafetyBriefing: () => Promise<void>;
  /** The player's session, once started: its id and when it began (ISO). */
  sessionId: string | null;
  sessionStartedAt: string | null;
  /** The hunt's map center, for the sunset banner when no stop has coordinates. */
  huntCenter: { lat: number; lng: number } | null;
}

/** Marks the onboarding "first hunt" milestone. Fire-and-forget; never blocks play. */
function markFirstHuntStarted(): void {
  fetch("/api/v1/onboarding", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ milestone_type: "first_hunt_started" }),
  }).catch(() => {});
}

interface StopsReply {
  stops: Find[];
  /** The hunt's navigation help level, or null from a server that doesn't send it. */
  navigationHelp: NavigationHelp | null;
  /** The hunt's window on a scheduled hunt; null otherwise. */
  schedule: PlaySchedule | null;
  /** Server clock minus device clock when the reply arrived; 0 when the server sent no time. */
  clockOffsetMs: number;
}

/** A release is fetched this long after it is due, so the server has passed it too. */
const RELEASE_GRACE_MS = 1500;
/** setTimeout's ceiling: a longer wait is cut short and simply scheduled again. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** The session's stops in play order (GET /api/v1/play/[huntId]/stops). */
async function fetchStops(huntId: string | string[] | undefined): Promise<StopsReply> {
  const res = await safeFetch(`/api/v1/play/${huntId}/stops`);
  const body = (await res.json()) as { stops?: Find[]; navigation_help?: unknown; schedule?: PlaySchedule | null };
  const schedule = body.schedule ?? null;
  const serverMs = schedule ? Date.parse(schedule.server_time) : Number.NaN;
  return {
    stops: body.stops ?? [],
    navigationHelp: isNavigationHelp(body.navigation_help) ? body.navigation_help : null,
    schedule,
    clockOffsetMs: Number.isFinite(serverMs) ? serverMs - Date.now() : 0,
  };
}

/**
 * Starts (or resumes) the play session, loads the stops and progress, and
 * finishes the hunt. Owns hunt-level state; per-stop state lives in useStopFlow.
 */
export function usePlaySession(huntId: string | string[] | undefined, celebration: CelebrationControls): PlaySession {
  const [finds, setFinds] = useState<Find[]>([]);
  const [huntMeta, setHuntMeta] = useState<HuntMetadata>({});
  const [navigationHelp, setNavigationHelp] = useState<NavigationHelp | null>(null);
  const [schedule, setSchedule] = useState<PlaySchedule | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [clueBoardOpen, setClueBoardOpen] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedFinds, setCompletedFinds] = useState<Set<string>>(new Set());
  const [sessionScore, setSessionScore] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Hunts with identity mode "codename_chosen" need an explorer name before
  // a session can start.
  const [needsCodename, setNeedsCodename] = useState(false);
  const [codenameError, setCodenameError] = useState<string | null>(null);
  const [needsFirstHunt, setNeedsFirstHunt] = useState<string | null>(null);
  const [huntComplete, setHuntComplete] = useState(false);
  const [huntSummary, setHuntSummary] = useState<HuntSummaryData | null>(null);
  const [safetyBriefing, setSafetyBriefing] = useState<SafetyBriefingRequest | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionStartedAt, setSessionStartedAt] = useState<string | null>(null);
  const [huntCenter, setHuntCenter] = useState<{ lat: number; lng: number } | null>(null);
  // The explorer-name choice survives the briefing: the tap sends it again.
  const startRequest = useRef<StartRequest>({});
  const { celebrate } = celebration;

  // ── Finish the hunt (used by the button and by a reload after the last stop) ──
  const finishHunt = useCallback(
    async (opts: FinishOptions) => {
      await safeFetch(`/api/v1/play/${huntId}/complete`, { method: "POST" });

      // Build summary from progress data
      const progressRes = await safeFetch(`/api/v1/play/${huntId}/progress`);
      const progress = await progressRes.json();
      const finalScore = progress.session?.total_score || 0;

      setHuntSummary({
        totalScore: finalScore,
        findsCompleted: opts.findsCompleted,
        totalFinds: opts.totalFinds,
        startedAt: progress.session?.started_at || "",
        completedAt: progress.session?.completed_at || new Date().toISOString(),
      });
      setHuntComplete(true);
      celebrate(
        "Hunt Complete!",
        !opts.hideScores && finalScore ? `${finalScore} points total` : undefined,
        "high"
      );
    },
    [huntId, celebrate]
  );

  const startOnce = useCallback(
    async (startOptions: StartOptions | undefined, safetyAck: SafetyAckPayload | null) => {
      setLoading(true);
      setLoadError(null);
      setCodenameError(null);
      setNeedsFirstHunt(null);
      // A new explorer-name choice replaces the old one; the rest is kept.
      if (startOptions?.codename) startRequest.current = { codename: startOptions.codename };
      else if (startOptions?.assign_codename) startRequest.current = { assign_codename: true };
      // The acknowledgement goes only with the request the tap sends, never
      // with a later retry: each one stands for a briefing the player saw.
      const request: StartRequest = safetyAck ? { ...startRequest.current, safety_ack: safetyAck } : startRequest.current;
      try {
        const startRes = await fetch(`/api/v1/play/${huntId}/start`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
        });
        if (!startRes.ok) {
          const startBody = await startRes.json().catch(() => ({}));
          // The hunt wants the player to pick an explorer name first.
          if (startBody.needs_codename) {
            setNeedsCodename(true);
            setSafetyBriefing(null);
            return;
          }
          // The Getaway is a second hunt: say which hunt comes first.
          if (startRes.status === 409 && startBody.needs_first_hunt) {
            setNeedsCodename(false);
            setSafetyBriefing(null);
            setNeedsFirstHunt(typeof startBody.error === "string" && startBody.error ? startBody.error : NEEDS_FIRST_HUNT_MESSAGE);
            return;
          }
          // The chosen name is taken: stay on the prompt and say so.
          if (startRes.status === 409 && startBody.codename_taken) {
            setNeedsCodename(true);
            setSafetyBriefing(null);
            setCodenameError(startBody.error || "That name is taken. Try another.");
            return;
          }
          // The safety briefing comes before the first clue (plan 8.4).
          if (startBody.needs_safety_ack) {
            const reply = startBody as NeedsSafetyAckReply;
            // The server wants a version this page doesn't have, or refused
            // the tap just sent: showing the sheet again would loop.
            if (
              safetyAck ||
              reply.notice_version !== SAFETY_NOTICE_VERSION ||
              reply.terms_version !== TERMS_VERSION ||
              !reply.briefing
            ) {
              throw new HttpError(startRes.status, BRIEFING_COPY.outdated);
            }
            setNeedsCodename(false);
            setSafetyBriefing({ facts: reply.briefing, context: reply.context });
            return;
          }
          throw new HttpError(startRes.status, startBody.error || `HTTP ${startRes.status}`);
        }
        const started = (await startRes.json().catch(() => ({}))) as { session?: { id?: unknown } };
        if (typeof started.session?.id === "string") setSessionId(started.session.id);
        setNeedsCodename(false);
        setSafetyBriefing(null);
        startRequest.current = {};

        // Drives the next-steps funnel surfaced after onboarding.
        markFirstHuntStarted();

        const [stopsReply, progressRes, meta] = await Promise.all([
          // This session's stops, already in its own order (random and assigned
          // orders differ per player; stable across reloads). A stop the
          // player hasn't started comes without its clue, place or challenge.
          fetchStops(huntId),
          safeFetch(`/api/v1/play/${huntId}/progress`),
          // Hunt metadata for anxiety-sensitive mode and scoring config (non-critical)
          safeFetch(`/api/v1/hunts/${huntId}`)
            .then((r) => r.json())
            .then((d) => {
              const lat = Number(d.hunt?.center_latitude);
              const lng = Number(d.hunt?.center_longitude);
              if (d.hunt?.center_latitude != null && Number.isFinite(lat) && Number.isFinite(lng)) {
                setHuntCenter({ lat, lng });
              }
              return (d.hunt?.metadata || {}) as HuntMetadata;
            })
            .catch(() => ({}) as HuntMetadata),
        ]);

        const allFinds = stopsReply.stops;
        const progressData = await progressRes.json();
        if (typeof progressData.session?.id === "string") setSessionId(progressData.session.id);
        if (typeof progressData.session?.started_at === "string") setSessionStartedAt(progressData.session.started_at);

        const doneCompletions = (progressData.completions || []).filter(
          (c: { completed_at: string | null }) => c.completed_at
        );
        const completed = new Set<string>(
          doneCompletions.map((c: { find_id: string }) => c.find_id)
        );

        // Seed the running-score chip from work already done this session.
        const priorScore = (progressData.session?.total_score as number | undefined) ??
          doneCompletions.reduce(
            (sum: number, c: { score?: number }) => sum + (c.score || 0),
            0
          );

        setHuntMeta(meta);
        setNavigationHelp(stopsReply.navigationHelp);
        setSchedule(stopsReply.schedule);
        setClockOffsetMs(stopsReply.clockOffsetMs);
        setFinds(allFinds);
        setCompletedFinds(completed);
        setSessionScore(priorScore);

        // Jump to the first incomplete stop: on a scheduled hunt the first
        // one that is out, and failing that the first still to come.
        const playableIdx = allFinds.findIndex((f: Find) => !completed.has(f.id) && !f.release_at);
        const nextIdx = playableIdx >= 0 ? playableIdx : allFinds.findIndex((f: Find) => !completed.has(f.id));
        if (nextIdx >= 0) {
          setCurrentIndex(nextIdx);
          // All clues at once: start on the list of open clues when there is a
          // choice. A scheduled hunt always starts there: it is the hunt's
          // home between visits (what is open, what is coming, when it ends).
          const openCount = allFinds.filter((f) => !completed.has(f.id)).length;
          setClueBoardOpen(
            readClueDelivery(meta as Record<string, unknown>) === "all_at_once" && (openCount > 1 || !!stopsReply.schedule)
          );
        } else if (allFinds.length > 0) {
          // Every stop is done but the hunt was never finished (the page was
          // reloaded before "Finish Hunt"). Finish it now so the session is
          // completed and the summary has real numbers. If that fails, land
          // on the last stop, where the Finish Hunt button is.
          setCurrentIndex(allFinds.length - 1);
          try {
            await finishHunt({
              findsCompleted: allFinds.filter((f) => completed.has(f.id)).length,
              totalFinds: allFinds.length,
              hideScores: !!meta.hide_scores,
            });
          } catch {
            // Finish Hunt stays available on the last stop.
          }
        }
      } catch (err) {
        // A failed start must land on the error screen with a retry, never on
        // a stale codename prompt, briefing or the "no stops" empty state.
        setNeedsCodename(false);
        setSafetyBriefing(null);
        setLoadError(errorMessage(err, "Failed to load hunt"));
      } finally {
        setLoading(false);
      }
    },
    [huntId, finishHunt]
  );

  const loadHunt = useCallback((startOptions?: StartOptions) => startOnce(startOptions, null), [startOnce]);

  // The briefing's main button. The server decides the variant; the page sends the versions it showed.
  const acceptSafetyBriefing = useCallback(
    () => startOnce(undefined, currentSafetyAck(safetyBriefing?.facts.variant)),
    [startOnce, safetyBriefing]
  );

  useEffect(() => {
    loadHunt();
  }, [loadHunt]);

  const refreshStops = useCallback(async () => {
    const fresh = await fetchStops(huntId);
    setFinds((current) => mergeStops(current, fresh.stops));
    setSchedule(fresh.schedule);
    if (fresh.schedule) setClockOffsetMs(fresh.clockOffsetMs);
  }, [huntId]);

  // Scheduled hunts: load the stops again when the next release is due, when
  // the hunt ends (so a player mid-stop is told, not left with refusals), and
  // whenever the player comes back to the app (a hunt runs for days, and a
  // timer does not survive the phone sleeping). Failures are left alone: the
  // next visit or release tries again.
  const nextReleaseAt = schedule?.phase === "ended" ? null : schedule?.next_release_at ?? schedule?.ends_at ?? null;
  const scheduled = !!schedule;
  useEffect(() => {
    if (!scheduled) return;
    const reload = () => {
      refreshStops().catch(() => undefined);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (nextReleaseAt) {
      const wait = Date.parse(nextReleaseAt) - (Date.now() + clockOffsetMs) + RELEASE_GRACE_MS;
      timer = setTimeout(reload, Math.min(Math.max(wait, RELEASE_GRACE_MS), MAX_TIMER_MS));
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearTimeout(timer);
    };
  }, [scheduled, nextReleaseAt, clockOffsetMs, refreshStops]);

  const applyStartedStop = useCallback((stop: Find) => {
    setFinds((current) => withStartedStop(current, stop));
  }, []);

  return {
    finds,
    refreshStops,
    applyStartedStop,
    huntMeta,
    delivery: readClueDelivery(huntMeta as Record<string, unknown>),
    // The play API's answer first; the hunt's settings if it didn't say.
    navigationHelp: navigationHelp ?? readNavigationHelp(huntMeta as Record<string, unknown>),
    schedule,
    clockOffsetMs,
    clueBoardOpen,
    setClueBoardOpen,
    currentIndex,
    setCurrentIndex,
    completedFinds,
    setCompletedFinds,
    sessionScore,
    setSessionScore,
    loading,
    loadError,
    needsCodename,
    codenameError,
    needsFirstHunt,
    huntComplete,
    huntSummary,
    loadHunt,
    finishHunt,
    safetyBriefing,
    acceptSafetyBriefing,
    sessionId,
    sessionStartedAt,
    huntCenter,
  };
}
