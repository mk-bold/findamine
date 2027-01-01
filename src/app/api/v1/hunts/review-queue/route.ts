import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, requireRole, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { logger } from "@/lib/utils/logger";
import { stopForReviewer, type QueueFindRow } from "@/lib/hunts/reviewer-view";
import { isWalked, type StopWalk } from "@/lib/hunts/walk";
import { huntsNeedingWalk, loadWalks } from "@/lib/hunts/walk-store";
import { normalizeHazardFlags } from "@/lib/safety/hazards";

const QUEUE_STATUSES = ["pending", "approved", "rejected"];
/** Postgres undefined_column. */
const UNDEFINED_COLUMN = "42703";
const QUEUE_COLUMNS_BEFORE_COVER = "id, title, description, ";
const QUEUE_COLUMNS_AFTER_COVER =
  "theme, theme_narrative, target_audience, play_mode, grade_range_min, grade_range_max, status, review_status, review_reason, review_submitted_at, reviewed_at, metadata, created_by, creator:users!created_by(display_name, role), finds(id, sort_order, clue_text, clue_hints, deleted_at, tasks(title, description, content, feedback, challenge_type), primers(title, content), locations(name, description, address, safety_notes, latitude, longitude, hazard_flags))";

/**
 * Hunts waiting on (or past) publish review, for the admin moderation page.
 * Includes each live stop's player-visible content (clue, hints, challenge,
 * feedback, primer, place and its safety notes) so a reviewer reads the whole
 * hunt, and review_submitted_at, which the decision must echo back
 * (POST /hunts/{id}/review). Admins and researchers only.
 *
 * For the reviewer checklist (plan 7.5) each place also carries its pin
 * (latitude, longitude) and hazard flags, and each hunt says whether it is
 * daylight only: `daylight_only` is the creator's setting
 * (hunts.metadata.daylight_only) and `daylight_only_auto` is true when a stop
 * is marked unlit at night. The rest of the metadata is not returned.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    requireRole(user, "admin", "researcher");

    const status = new URL(request.url).searchParams.get("status") || "pending";
    if (!QUEUE_STATUSES.includes(status)) {
      throw new ApiError(400, `Invalid status. Valid: ${QUEUE_STATUSES.join(", ")}`);
    }

    const supabase = await createSupabaseServiceClient();
    const run = (columns: string) =>
      supabase
        .from("hunts")
        .select(columns)
        .eq("review_status", status)
        .neq("status", "draft")
        .is("deleted_at", null)
        .order("review_submitted_at", { ascending: status === "pending", nullsFirst: false })
        .limit(100);

    let { data, error } = await run(`${QUEUE_COLUMNS_BEFORE_COVER}cover_image_url, ${QUEUE_COLUMNS_AFTER_COVER}`);
    // hunts.cover_image_url arrives with migration 079; until it is applied,
    // retry once without it so reviewers still get their queue.
    if (error?.code === UNDEFINED_COLUMN) {
      logger.warn("hunt_review_queue.cover_column_missing", { status });
      ({ data, error } = await run(`${QUEUE_COLUMNS_BEFORE_COVER}${QUEUE_COLUMNS_AFTER_COVER}`));
    }

    if (error) {
      logger.error("hunt_review_queue.load_failed", { status, error: error.message });
      throw new ApiError(500, "Couldn't load the review queue. Please try again.");
    }

    const rows = (data || []) as unknown as Array<Record<string, unknown> & { finds?: unknown; metadata?: unknown }>;
    // How each stop was checked on foot. Without it the queue still loads; stops just say nothing about it.
    const ids = rows.map((r) => String(r.id));
    const [walks, needWalk] = await Promise.all([loadWalks(supabase, ids), huntsNeedingWalk(supabase, ids)]).catch((err) => {
      logger.warn("hunt_review_queue.walks_missing", { status, error: err instanceof Error ? err.message : String(err) });
      return [new Map<string, StopWalk>(), new Set<string>()] as const;
    });
    const hunts = rows.map(({ metadata, ...hunt }) => {
      const finds = ((hunt.finds || []) as unknown as ReviewFindRow[])
        .filter((f) => !f.deleted_at)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((f) => {
          const stop = stopWithSafety(f);
          const walk = walks.get(f.id);
          const pin = { lat: stop.place?.latitude ?? null, lng: stop.place?.longitude ?? null };
          return { ...stop, walked: isWalked(walk, pin) ? (walk?.walked?.method ?? null) : needWalk.has(String(hunt.id)) ? "no" : null };
        });
      const meta = metadata as { daylight_only?: unknown; review_appeal?: unknown } | null;
      return {
        ...hunt,
        daylight_only: meta?.daylight_only === true,
        daylight_only_auto: finds.some((f) => f.place?.hazard_flags.includes("unlit_at_night")),
        review_appeal:
          meta?.review_appeal && typeof meta.review_appeal === "object" ? meta.review_appeal : null,
        finds,
      };
    });

    return Response.json({ hunts });
  } catch (error) {
    return errorResponse(error);
  }
}

type PlaceSafety = { latitude?: number | null; longitude?: number | null; hazard_flags?: unknown };
type ReviewFindRow = QueueFindRow & {
  id: string;
  locations: QueueFindRow["locations"] | (NonNullable<QueueFindRow["locations"]> & PlaceSafety);
};

/** The reviewer's view of a stop, plus its pin and hazard flags. */
function stopWithSafety(find: ReviewFindRow) {
  const view = stopForReviewer(find);
  const raw = (Array.isArray(find.locations) ? find.locations[0] : find.locations) as PlaceSafety | null | undefined;
  return {
    ...view,
    place: view.place
      ? {
          ...view.place,
          latitude: typeof raw?.latitude === "number" ? raw.latitude : null,
          longitude: typeof raw?.longitude === "number" ? raw.longitude : null,
          hazard_flags: normalizeHazardFlags(raw?.hazard_flags),
        }
      : null,
  };
}
