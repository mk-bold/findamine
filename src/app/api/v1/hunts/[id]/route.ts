import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getHuntBuilderAccess, requireHuntBuilder } from "@/lib/hunts/builder-access";
import {
  getAuthUser,
  errorResponse,
  ApiError,
} from "@/lib/utils/api-auth";
import { findsForViewer } from "../redact-finds";
import {
  canAccessHunt,
  changedReviewedHuntFields,
  isReviewer,
  requeuedMessage,
  REVIEWED_HUNT_FIELDS,
  REVIEWED_HUNT_TEXT_FIELDS,
  settleRequeue,
  withoutInternalReviewFields,
} from "@/lib/hunts/review";
import { firstFlagged } from "@/lib/hunts/text-filter";
import { logger } from "@/lib/utils/logger";
import { huntHasPlaySessions, prepareMetadataUpdate } from "../delivery-guard";
import { settleNavigationHelp } from "../navigation-help-guard";
import { editGuardFrom, notDraftResponse, staleResponse } from "../edit-guard";
import { isDeliveryLocked, stopsFrozen } from "@/lib/hunts/delivery-lock";
import { fullDeliveryMetadata, saveClueOrders, storedMetadata } from "@/lib/hunts/clue-orders-store";
import { readClueDelivery, withoutClueOrders } from "@/lib/play/clue-delivery";
import { isScheduledHunt, type HuntWindowSource } from "@/lib/hunts/schedule";

const SCHEDULED_DELIVERY_MESSAGE =
  "A scheduled hunt gives out every released clue at once. Remove the schedule to use a different clue order.";

const ROUTE = "/api/v1/hunts/[id]";
type Meta = Record<string, unknown> | null;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createSupabaseServiceClient();

    // The hunt and the caller's session are independent: look both up at once.
    const [{ data: hunt, error }, user] = await Promise.all([
      supabase
        .from("hunts")
        .select("*, finds(*, locations(*), tasks(*), primers(*))")
        .eq("id", id)
        .is("deleted_at", null)
        .single(),
      getAuthUser(request),
    ]);

    if (error || !hunt) throw new ApiError(404, "Hunt not found");

    // Drafts: owner and reviewers only. Published but not yet approved for the
    // public catalogue: also the creator's roster students.
    if (!(await canAccessHunt(supabase, hunt, user))) {
      throw new ApiError(404, "Hunt not found");
    }

    // Removed stops are soft-deleted; never hand them back. Then sort by order.
    // Only the hunt's editors get the stops' content: players get ids and
    // order here, and each stop's details from the play API once it is started.
    if (hunt.finds) {
      const live = (hunt.finds as { id: string; sort_order: number; deleted_at: string | null }[])
        .filter((f) => !f.deleted_at)
        .sort((a, b) => a.sort_order - b.sort_order);
      hunt.finds = findsForViewer(live, user, hunt.created_by);
    }

    const insider = !!user && (user.id === hunt.created_by || isReviewer(user.role));
    if (!insider) {
      // Players never see the creator's assigned orders, only their own (via /play/start).
      return Response.json({
        hunt: { ...withoutInternalReviewFields(hunt), metadata: withoutClueOrders(hunt.metadata ?? null) },
      });
    }
    // The editor shows clue delivery (and, for study hunts, the stop list)
    // read-only once locked, and the study toggle to admins/researchers only.
    const [has_play_sessions, metadata, builderAccess, stopHoldsRes] = await Promise.all([
      huntHasPlaySessions(supabase, hunt.id, ROUTE),
      fullDeliveryMetadata(supabase, hunt, ROUTE),
      getHuntBuilderAccess(user),
      supabase
        .from("stop_safety_holds")
        .select("find_id, reason, held_at, appeal_note, appealed_at")
        .eq("hunt_id", hunt.id)
        .is("released_at", null),
    ]);
    let stop_holds = stopHoldsRes.data ?? [];
    if (stopHoldsRes.error?.code === "42703") {
      const fallback = await supabase
        .from("stop_safety_holds")
        .select("find_id, reason, held_at")
        .eq("hunt_id", hunt.id)
        .is("released_at", null);
      stop_holds = (fallback.data ?? []).map((h) => ({ ...h, appeal_note: null, appealed_at: null }));
    }
    const delivery_locked = isDeliveryLocked({ status: hunt.status, hasPlaySessions: has_play_sessions });
    return Response.json({
      hunt: {
        ...hunt,
        metadata,
        stop_holds,
        delivery_locked,
        has_play_sessions,
        // Scoring version and solve window can change only before the first play session.
        scoring_locked: has_play_sessions,
        // A locked scheduled hunt freezes its stops too (issue #14).
        stops_frozen: stopsFrozen({ locked: delivery_locked, metadata }) || (delivery_locked && isScheduledHunt(hunt as HuntWindowSource)),
        viewer_can_set_study_hunt: isReviewer(user.role),
        // False once building access is revoked: the owner can still view,
        // unpublish and delete the hunt, and the page hides the rest.
        viewer_can_build: builderAccess.canBuild,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const user = await requireHuntBuilder(await getAuthUser(request));

    const body = await request.json();
    const supabase = await createSupabaseServiceClient();

    // Verify ownership
    const { data: existingRow } = await supabase
      .from("hunts")
      .select(`created_by, status, review_status, metadata, starts_at, ends_at, ${REVIEWED_HUNT_FIELDS.join(", ")}`)
      .eq("id", id)
      .is("deleted_at", null)
      .single();
    const existing = existingRow as unknown as
      | ({ created_by: string; status: string; review_status: string | null } & Record<string, unknown>)
      | null;

    if (!existing) throw new ApiError(404, "Hunt not found");
    if (
      existing.created_by !== user.id &&
      !["admin", "researcher"].includes(user.role)
    ) {
      throw new ApiError(403, "Not authorized to edit this hunt");
    }
    const guard = editGuardFrom(body);
    const notDraft = notDraftResponse(guard, existing.status);
    if (notDraft) return notDraft;

    const allowedFields = [
      "title", "description", "target_audience", "play_mode",
      "center_latitude", "center_longitude", "search_radius_km",
      "estimated_duration_min", "grade_range_min", "grade_range_max",
      "subject_domains", "max_teams", "min_team_size", "max_team_size",
      "allow_late_join", "identity_mode", "is_template", "metadata",
      "theme", "theme_narrative", "difficulty_progression",
    ];

    const updates: Record<string, unknown> = {};
    for (const field of allowedFields) {
      if (body[field] !== undefined) updates[field] = body[field];
    }

    if (updates.title !== undefined) {
      if (typeof updates.title !== "string" || !updates.title.trim()) {
        throw new ApiError(400, "Hunt title cannot be empty");
      }
      updates.title = updates.title.trim();
    }
    if (Object.keys(updates).length === 0) {
      throw new ApiError(400, "No editable fields provided");
    }
    // Clue delivery (and its assigned orders, kept in their own table) is
    // locked once the hunt is published or played; the study flag is for
    // admins and researchers only.
    let delivery: { before: Meta; after: Meta } | null = null;
    if (updates.metadata !== undefined) {
      if (updates.metadata !== null && (typeof updates.metadata !== "object" || Array.isArray(updates.metadata))) {
        throw new ApiError(400, "Hunt settings must be an object");
      }
      // Daylight only (D15) is read as `=== true` everywhere; keep the stored value a boolean.
      const daylightOnly = (updates.metadata as Meta | null)?.daylight_only;
      if (daylightOnly !== undefined && typeof daylightOnly !== "boolean") {
        throw new ApiError(400, "Daylight only must be true or false");
      }
      delivery = await prepareMetadataUpdate(supabase, {
        hunt: { id, status: existing.status, metadata: existing.metadata as Meta },
        incoming: updates.metadata as Meta,
        canSetStudyFlag: isReviewer(user.role),
        route: ROUTE,
      });
      // Difficulty (navigation help) shares that lock: it can't change once
      // the hunt is published or played.
      const settled = await settleNavigationHelp(supabase, {
        hunt: { id, status: existing.status },
        before: delivery.before,
        after: delivery.after,
        route: ROUTE,
      });
      delivery = { before: delivery.before, after: settled };
      // A scheduled hunt hands out every released clue at once (issue #14):
      // a set order could put a player on a stop that is not out yet.
      if (isScheduledHunt(existing as HuntWindowSource) && readClueDelivery(delivery.after) !== "all_at_once") {
        throw new ApiError(400, SCHEDULED_DELIVERY_MESSAGE);
      }
      updates.metadata = storedMetadata(delivery.after);
    }

    const before: Record<string, unknown> = existing;
    const textEdits = REVIEWED_HUNT_TEXT_FIELDS.filter(
      (field) => updates[field] !== undefined && updates[field] !== before[field]
    );
    const flagged = firstFlagged(
      textEdits.map((field) => ({
        label: `the ${field === "theme_narrative" ? "story" : field}`,
        text: typeof updates[field] === "string" ? (updates[field] as string) : null,
      }))
    );
    if (flagged) {
      throw new ApiError(400, `${flagged[0].toUpperCase()}${flagged.slice(1)} contains language that isn't allowed on Findamine.`);
    }

    const update = supabase.from("hunts").update(updates).eq("id", id);
    const { data: hunt, error } = guard.version
      ? await update.eq("updated_at", guard.version).select().maybeSingle()
      : await update.select().single();

    if (error) {
      logger.error("hunt.update_failed", { huntId: id, error: error.message });
      throw new ApiError(500, "Couldn't save the hunt. Please try again.");
    }
    if (!hunt) return staleResponse();
    if (delivery) {
      await saveClueOrders(supabase, { huntId: id, before: delivery.before, after: delivery.after, route: ROUTE });
      hunt.metadata = delivery.after;
    }

    // Reviewers approved the old wording and settings (audience, play mode,
    // grades, place...): changing any of them on a listed hunt takes it out of
    // the catalogue until it is reviewed again. The database trigger enforces
    // this (and moves review_submitted_at forward on edits to a pending hunt);
    // settleRequeue reads what happened so the response tells the editor.
    const wasListed = existing.review_status === "approved" && existing.status !== "draft";
    const predicted = changedReviewedHuntFields(before, updates).length > 0;
    if (await settleRequeue(supabase, id, wasListed, predicted)) {
      return Response.json({
        hunt: { ...hunt, review_status: "pending", is_public: false },
        review_status: "pending",
        message: requeuedMessage(user.id, existing.created_by),
      });
    }

    return Response.json({ hunt });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // No building access needed: whoever made a hunt can always take it down,
    // also after their access was revoked. Ownership is checked below.
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();

    // Verify ownership
    const { data: existing } = await supabase
      .from("hunts")
      .select("created_by")
      .eq("id", id)
      .single();

    if (!existing) throw new ApiError(404, "Hunt not found");
    if (
      existing.created_by !== user.id &&
      !["admin", "researcher"].includes(user.role)
    ) {
      throw new ApiError(403, "Not authorized to delete this hunt");
    }

    // Soft delete
    const { error } = await supabase
      .from("hunts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);

    if (error) {
      logger.error("hunt.delete_failed", { huntId: id, error: error.message });
      throw new ApiError(500, "Couldn't delete the hunt. Please try again.");
    }

    return Response.json({ message: "Hunt deleted" });
  } catch (error) {
    return errorResponse(error);
  }
}
