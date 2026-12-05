import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { logger } from "@/lib/utils/logger";
import { botGuard } from "@/lib/utils/bot-guard";
import { trackEvent } from "@/lib/utils/track-event";
import { runAfter } from "@/lib/utils/run-after";
import { activeTeamIdsInHunt, teamModeOf } from "../../../teams/team-rules";
import { canAccessHunt } from "@/lib/hunts/review";
import { internalError } from "@/lib/utils/internal-error";
import {
  orderIndexFor,
  readClueDelivery,
  readClueOrders,
  sessionDeliveryMetadata,
  type ClueDelivery,
} from "@/lib/play/clue-delivery";
import { fullDeliveryMetadata } from "@/lib/hunts/clue-orders-store";
import { readNavigationHelp, sessionNavigationHelpMetadata, type NavigationHelp } from "@/lib/play/navigation-help";
import {
  HUNT_ENDED_MESSAGE,
  formatInZone,
  huntPhase,
  readHuntWindow,
  readScheduleTimeZone,
  type HuntWindowSource,
} from "@/lib/hunts/schedule";
import { TERMS_VERSION } from "@/lib/constants/legal";
import { NEEDS_FIRST_HUNT_DB_MESSAGE, NEEDS_FIRST_HUNT_MESSAGE, blockedFromSecondHunt, isSecondHunt } from "@/lib/hunts/second-hunt";
import { completedSessionsFor } from "@/lib/services/second-hunt";
import { recordSafetyAcknowledgement, type SafetyAckContext, type SafetyVariant } from "@/lib/legal/records";
import { summarizeHazards, type StopSafetyFacts } from "@/lib/safety/hazards";
import { fetchNwsWeatherAlerts } from "@/lib/safety/nws-weather";
import { StopHoldError, listHeldFindIds } from "@/lib/safety/stop-holds";
import { isAppUserAgent } from "@/lib/native/user-agent";
import { darknessDuring } from "@/lib/play/daylight";
import {
  DAYLIGHT_ONLY_AFTER_DARK_MESSAGE,
  SAFETY_ACK_MAX_AGE_MS,
  SAFETY_DARK_DEFAULT_MINUTES,
  SAFETY_DARK_MAX_MINUTES,
  SAFETY_NOTICE_VERSION,
  briefingLines,
  isCurrentSafetyAck,
  safetyVariantForRole,
  type BriefingFacts,
  type NeedsSafetyAckReply,
} from "@/lib/play/safety";

const PLAYABLE_STATUSES = ["published", "enrollment_open", "in_progress"];
const ROUTE = "/api/v1/play/[huntId]/start";

/**
 * POST /api/v1/play/[huntId]/start: start a play session, or resume the
 * caller's active one.
 *
 * Body (JSON, every field optional):
 *   codename         an explorer name, on a "codename_chosen" hunt
 *   assign_codename  true: pick an explorer name for me
 *   safety_ack       { notice_version, terms_version }: the player tapped
 *                    "I agree. Start the hunt" (or the child button) on the
 *                    safety briefing. Both must equal the current
 *                    SAFETY_NOTICE_VERSION and TERMS_VERSION. A `variant`
 *                    the client sends is ignored: the server decides it.
 *
 * Replies:
 *   201 { session, resumed: false, identity_mode, clue_delivery, ... }  new session
 *   200 { session, resumed: true, ... }                                  resumed
 *   400 { needs_codename: true }    the hunt needs an explorer name first
 *   409 { error }                   not yet open, ended, no team
 *   409 { error, codename_taken: true }  the chosen explorer name is taken
 *   409 { error, daylight_only_after_dark: true }  see below
 *   409 { error, needs_first_hunt: true }  The Getaway before a first hunt
 *                                   is finished (lib/hunts/second-hunt)
 *   428 { needs_safety_ack: true, context, briefing, notice_version, terms_version, error }
 *
 * The safety briefing (plan section 8, decisions D4, D11, D14) is enforced
 * here, not in the browser. A NEW session is never created unless the request
 * carries a current `safety_ack`; without one the reply is 428 with the facts
 * the briefing shows (`briefing`, see BriefingFacts in lib/play/safety.ts).
 * 428 (Precondition Required) sits beside `needs_codename`'s 400: the play
 * page checks the flag in the body, shows the sheet, and sends the same
 * request again with `safety_ack` added. It is the last check before the
 * insert, so a player is never asked to agree and then refused for something
 * else. With an ack the session is created with the acknowledgement in its
 * metadata (`safety_ack`, written by the same insert, so the record shows the
 * warning came first) and a public.safety_acknowledgements row (context
 * new_session).
 *
 * A RESUME needs nothing when the session's latest acknowledgement is under
 * 12 hours old. Older (or none, e.g. a session from before the briefing), it
 * replies 428 with context "resume", and records a row with context resume
 * when the ack comes back (D14).
 *
 * Each player taps on their own device: the acknowledgement is tied to the
 * caller's own session and user id, so on a team hunt one member never
 * accepts for the others.
 *
 * Daylight (D15): a hunt is daylight only when hunts.metadata.daylight_only is
 * true or any stop is flagged unlit_at_night. A new session of such a hunt is
 * refused (409, daylight_only_after_dark) between sunset and sunrise at the
 * first stop's coordinates, which the server already has: no player location
 * is used. A resume is never refused, only warned. Everyone else is warned
 * when it is dark already or the sun sets within the hunt's
 * estimated_duration_min (60 minutes when the hunt has none).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ huntId: string }> }
) {
  const blocked = await botGuard(request);
  if (blocked) return blocked;

  const start = performance.now();
  try {
    const { huntId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    runAfter("track_play_start", () =>
      trackEvent({ userId: user.id, eventType: "play_start", payload: { hunt_id: huntId } })
    );

    logger.info("play.start", { path: `/api/v1/play/${huntId}/start`, userId: user.id });

    const supabase = await createSupabaseServiceClient();

    // Check hunt exists and is playable
    const { data: hunt } = await supabase
      .from("hunts")
      .select("id, title, status, identity_mode, created_by, play_mode, review_status, metadata, starts_at, ends_at, estimated_duration_min")
      .eq("id", huntId)
      .maybeSingle();

    if (!hunt || !PLAYABLE_STATUSES.includes(hunt.status)) {
      // Preview play of an unpublished hunt is deliberately NOT allowed here:
      // the answer/complete routes pick up any active session and write real
      // points, referral shares, streaks, badges and study events for it, and
      // nothing downstream can yet tell a preview session from a real one.
      // The owner gets told why instead of a bare "not found".
      const canManage =
        !!hunt && (hunt.created_by === user.id || ["admin", "researcher"].includes(user.role));
      if (canManage) {
        throw new ApiError(
          409,
          "This hunt isn't published yet, so it can't be played. Publish it first to try it out."
        );
      }
      throw new ApiError(404, "Hunt not found or not available");
    }

    // Published but not yet approved for the public catalogue: only the
    // creator, reviewers, and the creator's roster students may play it.
    if (!(await canAccessHunt(supabase, hunt, user))) {
      throw new ApiError(404, "Hunt not found or not available");
    }

    const raw: unknown = await request.json().catch(() => ({}));
    const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const nowMs = Date.now();
    const variant = safetyVariantForRole(user.role);
    const platform = isAppUserAgent(request.headers.get("user-agent")) ? "app" : "web";
    const ackSent = isCurrentSafetyAck(body.safety_ack);

    // Check for existing active session
    const { data: existing } = await supabase
      .from("play_sessions")
      .select("id, codename, metadata")
      .eq("hunt_id", huntId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    // Clue delivery is locked once a hunt is published, so the mode and the
    // player's order group (assigned orders) are fixed for every session.
    const delivery = deliveryFor(await fullDeliveryMetadata(supabase, hunt, ROUTE), huntId, user.id);

    if (existing) {
      // D14: a resume more than 12 hours after the last tap shows the
      // briefing again. Never refused for the dark, only warned.
      const lastAck = await lastAcknowledgedMs(supabase, existing, user.id);
      if (lastAck === null || nowMs - lastAck > SAFETY_ACK_MAX_AGE_MS) {
        const briefing = await loadBriefing(supabase, hunt, variant, nowMs);
        if (!ackSent) return needsSafetyAck("resume", briefing, hunt.identity_mode);
        await recordSafetyAcknowledgement(supabase, {
          userId: user.id,
          huntId,
          playSessionId: existing.id,
          noticeVersion: SAFETY_NOTICE_VERSION,
          termsVersion: TERMS_VERSION,
          variant,
          context: "resume",
          shown: shownRecord(briefing, platform),
        });
      }
      return Response.json({
        session: existing,
        resumed: true,
        identity_mode: hunt.identity_mode,
        ...playerDelivery(delivery, existing.metadata),
      });
    }

    // The Getaway is everyone's second hunt: it can't be started before the
    // player has finished another hunt. Checked before the briefing, so
    // nobody agrees to it and is then turned away. A resume (above) is never
    // refused. Migration 094 enforces the same rule on the insert.
    if (isSecondHunt(huntId)) {
      const finished = await completedSessionsFor(supabase, user.id).catch((err: unknown) => {
        throw internalError(ROUTE, { message: err instanceof Error ? err.message : String(err) });
      });
      if (blockedFromSecondHunt(huntId, user.role, finished)) return needsFirstHunt();
    }

    // Scheduled hunts (issue #14): one window for everyone. A player can join
    // at any point while it is open, not before and not after. Someone who
    // already has a session (above) can always get back into it.
    const window = readHuntWindow(hunt as HuntWindowSource);
    const phase = huntPhase(window, nowMs);
    if (window && phase === "upcoming") {
      const zone = readScheduleTimeZone(hunt.metadata as Record<string, unknown> | null);
      throw new ApiError(409, `This hunt starts ${formatInZone(window.startsAtMs, zone)}. Come back then to play.`);
    }
    if (phase === "ended") throw new ApiError(409, HUNT_ENDED_MESSAGE);

    // D15: no new start of a daylight-only hunt between sunset and sunrise.
    const briefing = await loadBriefing(supabase, hunt, variant, nowMs);
    if (briefing.daylight_only && briefing.dark === "now") {
      return Response.json(
        { error: DAYLIGHT_ONLY_AFTER_DARK_MESSAGE, daylight_only_after_dark: true },
        { status: 409 }
      );
    }

    // On team hunts the session belongs to the team the player is on. The
    // team comes from their membership, never from the request body.
    let teamId: string | null = null;
    if (teamModeOf(hunt.play_mode) !== "solo") {
      const teamIds = await activeTeamIdsInHunt(supabase, user.id, huntId);
      teamId = teamIds[0] ?? null;
      const canManage =
        hunt.created_by === user.id || ["admin", "researcher"].includes(user.role);
      if (!teamId && !canManage) {
        throw new ApiError(
          409,
          teamModeOf(hunt.play_mode) === "self_select"
            ? "This is a team hunt. Join or create a team on the hunt page before you start."
            : "This is a team hunt and you haven't been assigned to a team yet. Ask your teacher."
        );
      }
    }

    // Explorer name: a chosen one is checked now, a random one is picked only
    // once the session is about to be created (after the briefing).
    let codename: string | null = null;
    let assignCodename = hunt.identity_mode === "codename_assigned";
    if (hunt.identity_mode === "codename_chosen") {
      codename = typeof body.codename === "string" ? body.codename.trim().slice(0, 40) || null : null;
      if (!codename && body.assign_codename === true) {
        // Player asked us to pick a name for them
        assignCodename = true;
      } else if (codename) {
        // Taken by someone else? (A replaying player may reuse their own name.)
        const { data: dups } = await supabase
          .from("play_sessions")
          .select("id")
          .eq("hunt_id", huntId)
          .eq("codename", codename)
          .neq("user_id", user.id)
          .limit(1);
        if (dups && dups.length > 0) {
          // Flagged so the page can tell it from the other 409s (schedule, team, dark).
          return Response.json(
            { error: "That explorer name is already taken in this hunt. Try another!", codename_taken: true },
            { status: 409 }
          );
        }
      } else {
        return needsCodename(hunt.identity_mode);
      }
    }

    // The briefing comes last, right before the first clue.
    if (!ackSent) return needsSafetyAck("new_session", briefing, hunt.identity_mode);

    if (assignCodename) {
      const { data: result } = await supabase.rpc("assign_random_codename", {
        p_hunt_id: huntId,
      });
      codename = (result as string) || null;
      if (!codename && hunt.identity_mode === "codename_chosen") return needsCodename(hunt.identity_mode);
    }

    const shown = shownRecord(briefing, platform);
    const { data: session, error } = await supabase
      .from("play_sessions")
      .insert({
        hunt_id: huntId,
        user_id: user.id,
        team_id: teamId,
        codename,
        // Recorded for researchers: the mode and, for assigned orders, the
        // group; and the hunt's difficulty (navigation help level).
        metadata: {
          ...sessionDeliveryMetadata(delivery.mode, delivery.orderIndex),
          ...sessionNavigationHelpMetadata(delivery.navigationHelp),
          // The briefing tap (plan 8.4 phase 1), in the insert that creates
          // the session. No location, IP address or device id.
          safety_ack: {
            notice_version: SAFETY_NOTICE_VERSION,
            terms_version: TERMS_VERSION,
            variant,
            context: "new_session",
            shown,
            acknowledged_at: new Date(nowMs).toISOString(),
          },
        },
      })
      .select()
      .single();

    if (error) {
      // Migration 094's backstop: the same rule as the check above.
      if (error.code === "23514" && (error.message ?? "").includes(NEEDS_FIRST_HUNT_DB_MESSAGE)) {
        return needsFirstHunt();
      }
      // Two start requests raced (double tap, or the page mounting twice) and
      // the other one created the active session first: resume that one. It
      // recorded its own acknowledgement.
      if (error.code === "23505") {
        const { data: raced } = await supabase
          .from("play_sessions")
          .select("id, codename")
          .eq("hunt_id", huntId)
          .eq("user_id", user.id)
          .eq("status", "active")
          .maybeSingle();
        if (raced) {
          return Response.json({
            session: raced,
            resumed: true,
            identity_mode: hunt.identity_mode,
            ...playerDelivery(delivery, null),
          });
        }
      }
      throw internalError("/api/v1/play/[huntId]/start", error);
    }

    // The durable, insert-only copy (migration 093). The session's metadata
    // already holds the record, so a failure here is logged, not fatal.
    try {
      await recordSafetyAcknowledgement(supabase, {
        userId: user.id,
        huntId,
        playSessionId: session.id as string,
        noticeVersion: SAFETY_NOTICE_VERSION,
        termsVersion: TERMS_VERSION,
        variant,
        context: "new_session",
        shown,
      });
    } catch (ackError) {
      logger.error("play.start.safety_ack_record_failed", {
        huntId,
        sessionId: session.id,
        error: ackError instanceof Error ? ackError.message : String(ackError),
      });
    }

    logger.info("play.started", { userId: user.id, huntId, durationMs: Math.round(performance.now() - start) });

    return Response.json(
      {
        session,
        resumed: false,
        identity_mode: hunt.identity_mode,
        ...playerDelivery(delivery, null),
      },
      { status: 201 }
    );
  } catch (error) {
    logger.error("play.start.error", { durationMs: Math.round(performance.now() - start), error: error instanceof Error ? error.message : String(error) });
    return errorResponse(error);
  }
}

/** `needs_first_hunt` tells the play page to say which hunt comes first. */
function needsFirstHunt(): Response {
  return Response.json({ error: NEEDS_FIRST_HUNT_MESSAGE, needs_first_hunt: true }, { status: 409 });
}

/** `needs_codename` tells the play page to show the name prompt. */
function needsCodename(identityMode: unknown): Response {
  return Response.json(
    {
      error: "Please choose an explorer name for this hunt",
      needs_codename: true,
      identity_mode: identityMode,
    },
    { status: 400 }
  );
}

/** `needs_safety_ack` tells the play page to show the safety briefing. */
function needsSafetyAck(context: SafetyAckContext, briefing: BriefingFacts, identityMode: unknown): Response {
  const reply: NeedsSafetyAckReply & { identity_mode: unknown } = {
    error: "Read the safety briefing before you start. If it doesn't appear, close and reopen Findamine.",
    needs_safety_ack: true,
    context,
    briefing,
    notice_version: SAFETY_NOTICE_VERSION,
    terms_version: TERMS_VERSION,
    identity_mode: identityMode,
  };
  return Response.json(reply, { status: 428 });
}

/** What is stored as "shown" with an acknowledgement: the hunt-specific lines and context. */
function shownRecord(facts: BriefingFacts, platform: "app" | "web"): Record<string, unknown> {
  return {
    lines: briefingLines(facts),
    stop_count: facts.stop_count,
    stops_with_notes: facts.stops_with_notes,
    dark: facts.dark,
    daylight_only: facts.daylight_only,
    ...(facts.weather_alerts && facts.weather_alerts.length > 0 ? { weather_alerts: facts.weather_alerts } : {}),
    parent_line: facts.variant === "teen",
    platform,
  };
}

interface HuntForBriefing {
  id: string;
  title?: string | null;
  metadata?: unknown;
  estimated_duration_min?: number | null;
}

interface LocationFacts extends StopSafetyFacts {
  latitude?: number | null;
  longitude?: number | null;
}

/**
 * The briefing's hunt-specific facts: stop count, stops with notes, hazard
 * lines, daylight only, and darkness at the first stop (by sort order) over
 * the hunt's estimated duration.
 */
async function loadBriefing(
  supabase: SupabaseClient,
  hunt: HuntForBriefing,
  variant: SafetyVariant,
  nowMs: number
): Promise<BriefingFacts> {
  // Stops on a safety hold are not played (D13), so the briefing leaves them out.
  const [{ data: finds, error }, heldIds] = await Promise.all([
    supabase.from("finds").select("id, location_id, sort_order").eq("hunt_id", hunt.id).is("deleted_at", null),
    listHeldFindIds(supabase, hunt.id).catch((err: unknown) => {
      throw internalError(ROUTE, err instanceof StopHoldError ? err.dbError : { message: String(err) });
    }),
  ]);
  if (error) throw internalError(ROUTE, error);
  const ordered = [...((finds ?? []) as { id: string; location_id: string | null; sort_order: number | null }[])]
    .filter((f) => !heldIds.has(f.id))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  const locationIds = [...new Set(ordered.map((f) => f.location_id).filter((id): id is string => !!id))];
  const places = new Map<string, LocationFacts>();
  if (locationIds.length > 0) {
    const { data: locations, error: locationError } = await supabase
      .from("locations")
      .select("id, latitude, longitude, safety_notes, hazard_flags")
      .in("id", locationIds);
    if (locationError) throw internalError(ROUTE, locationError);
    for (const row of (locations ?? []) as (LocationFacts & { id: string })[]) places.set(row.id, row);
  }

  const stops: LocationFacts[] = ordered.map((f) => (f.location_id ? places.get(f.location_id) : undefined) ?? {});
  const summary = summarizeHazards(stops);
  const metadata = (hunt.metadata ?? {}) as Record<string, unknown>;
  const first = stops.find((s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude));
  const estimate = Number(hunt.estimated_duration_min);
  const minutes =
    Number.isFinite(estimate) && estimate > 0 ? Math.min(estimate, SAFETY_DARK_MAX_MINUTES) : SAFETY_DARK_DEFAULT_MINUTES;
  const weatherAlerts = first
    ? await fetchNwsWeatherAlerts(first.latitude as number, first.longitude as number)
    : [];

  return {
    hunt_title: typeof hunt.title === "string" && hunt.title.trim() ? hunt.title.trim() : "this hunt",
    stop_count: ordered.length,
    stops_with_notes: summary.stopsWithNotes,
    hazard_lines: summary.lines,
    daylight_only: metadata.daylight_only === true || summary.anyUnlit,
    dark: first ? darknessDuring(first.latitude as number, first.longitude as number, new Date(nowMs), minutes) : "none",
    ...(weatherAlerts.length > 0 ? { weather_alerts: weatherAlerts } : {}),
    variant,
  };
}

/**
 * When the session's player last acknowledged the briefing: the newest
 * safety_acknowledgements row for the session, or the acknowledgement the
 * start route wrote into its metadata. Null when there is neither, so the
 * briefing is shown (a failed read asks again rather than skipping it).
 */
async function lastAcknowledgedMs(
  supabase: SupabaseClient,
  session: { id: string; metadata?: unknown },
  userId: string
): Promise<number | null> {
  const { data, error } = await supabase
    .from("safety_acknowledgements")
    .select("acknowledged_at")
    .eq("play_session_id", session.id)
    .eq("user_id", userId)
    .order("acknowledged_at", { ascending: false })
    .limit(1);
  if (error) logger.warn("play.start.safety_ack_read_failed", { sessionId: session.id, error: error.message });
  const fromTable = ((data ?? []) as { acknowledged_at?: string | null }[])[0]?.acknowledged_at;
  const meta = (session.metadata ?? {}) as Record<string, unknown>;
  const fromMetadata = (meta.safety_ack as { acknowledged_at?: unknown } | undefined)?.acknowledged_at;
  const times = [fromTable, fromMetadata]
    .map((value) => (typeof value === "string" ? Date.parse(value) : Number.NaN))
    .filter((ms) => Number.isFinite(ms));
  return times.length > 0 ? Math.max(...times) : null;
}

interface Delivery {
  mode: ClueDelivery;
  orders: string[][];
  orderIndex: number | null;
  assignment: { userId: string; huntId: string; orderCount: number };
  /** How much navigation help the hunt gives (lib/play/navigation-help). */
  navigationHelp: NavigationHelp;
}

/** The hunt's clue delivery mode and this player's assigned order group. */
function deliveryFor(huntMetadata: Record<string, unknown> | null, huntId: string, userId: string): Delivery {
  const mode = readClueDelivery(huntMetadata);
  const orders = readClueOrders(huntMetadata);
  const assignment = { userId, huntId, orderCount: orders.length };
  const orderIndex = mode === "assigned_order" && orders.length > 0 ? orderIndexFor(null, assignment) : null;
  return { mode, orders, orderIndex, assignment, navigationHelp: readNavigationHelp(huntMetadata) };
}

/**
 * What the player is told: the mode and, for assigned orders, their own group
 * and its order (the hunt's other orders never leave the server), and the
 * hunt's difficulty.
 */
function playerDelivery(delivery: Delivery, sessionMetadata: Record<string, unknown> | null) {
  const orderIndex = delivery.orderIndex === null ? null : orderIndexFor(sessionMetadata, delivery.assignment);
  return {
    clue_delivery: delivery.mode,
    clue_order_index: orderIndex,
    clue_order: orderIndex === null ? null : delivery.orders[orderIndex] ?? null,
    navigation_help: delivery.navigationHelp,
  };
}
