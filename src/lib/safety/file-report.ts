import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/utils/api-auth";
import { isValidTargetType, reportTargetFor, resolveReportTarget } from "@/lib/moderation/report-targets";
import { blockUser } from "@/lib/moderation/blocks";
import {
  notifyAdminsOfStopSafetyReport,
  notifyModeratorsOfReport,
  notifyOfStopHold,
} from "@/lib/moderation/notify";
import { HOLD_CATEGORIES, STOP_SAFETY_CATEGORIES, isStopSafetyCategory } from "@/lib/safety/stop-reports";
import { checkAutoHold, type AutoHoldResult } from "@/lib/safety/stop-holds";

/**
 * Filing a report: the body of POST /api/v1/reports, shared with
 * POST /api/v1/play/[huntId]/skip-unsafe so a skipped stop is reported
 * exactly like any other stop report.
 *
 * The three stop safety reasons (lib/safety/stop-reports.ts) are accepted for
 * a hunt stop only. An "unsafe place" or "private property" report may hold
 * the stop (D13): checked right after the report is saved, so the second
 * player's report hides the stop before their request returns.
 */

export const CONTENT_REPORT_CATEGORIES = ["mean_hurtful", "inappropriate", "spam", "off_topic", "other"] as const;
export const REPORT_CATEGORIES: readonly string[] = [...CONTENT_REPORT_CATEGORIES, ...STOP_SAFETY_CATEGORIES];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Postgres: CHECK violation / undefined column — migration 072 not applied yet. */
const PRE_072_CODES = new Set(["23514", "42703", "PGRST204"]);

export const STOP_SAFETY_ONLY_MESSAGE = "That reason is only for hunt stops.";

export interface ReportInput {
  category?: unknown;
  target_type?: unknown;
  target_id?: unknown;
  comment?: unknown;
  block?: unknown;
}

export interface Reporter {
  id: string;
  role: string;
}

export interface FiledReport {
  blocked: boolean;
  /** A stop safety reason. */
  stopSafety: boolean;
  /** The stop is on hold now (D13). */
  held: boolean;
  /** Alerts to send once the response is out: pass to after(). Never throws. */
  followUp: () => Promise<void>;
}

/** Validate, resolve and store a report. Throws ApiError for anything the player must fix. */
export async function fileReport(supabase: SupabaseClient, user: Reporter, body: ReportInput): Promise<FiledReport> {
  const { category, target_type, target_id, comment } = body;

  if (typeof category !== "string" || !REPORT_CATEGORIES.includes(category)) {
    throw new ApiError(400, `Invalid category. Valid: ${REPORT_CATEGORIES.join(", ")}`);
  }
  if (typeof target_type !== "string" || !target_type || typeof target_id !== "string" || !target_id) {
    throw new ApiError(400, "target_type and target_id required");
  }
  if (!isValidTargetType(target_type)) {
    throw new ApiError(400, "Invalid target_type");
  }
  const stopSafety = isStopSafetyCategory(category);
  // An unsafe place, private property or a closed place is about a stop.
  if (stopSafety && target_type !== "find") throw new ApiError(400, STOP_SAFETY_ONLY_MESSAGE);
  // entity_id is a UUID column; a non-UUID would fail the insert with a 500.
  if (!UUID_RE.test(target_id)) {
    throw new ApiError(400, "target_id must be a UUID");
  }

  const target = reportTargetFor(target_type);
  const resolved = await resolveReportTarget(supabase, target, target_id, { id: user.id, role: user.role });
  if (!resolved.found) throw new ApiError(404, "We couldn't find what you're reporting. It may already be gone.");
  if (resolved.reportedUserId === user.id) throw new ApiError(400, "You can't report your own content.");

  const note = typeof comment === "string" ? comment.trim() : "";
  const typeTag = target.stored === target_type ? "" : `[${target_type.slice(0, 40)}]`;
  const details = [typeTag, note].filter(Boolean).join(" ").slice(0, 1000) || null;

  const row = {
    reporter_id: user.id,
    entity_type: target.stored,
    entity_id: target_id,
    reason: category,
    details,
    status: "pending",
    reported_user_id: resolved.reportedUserId,
    content_snapshot: resolved.snapshot,
  };

  let { error } = await supabase.from("moderation_reports").insert(row);
  if (error && error.code && PRE_072_CODES.has(error.code)) {
    // Pre-072 schema: old entity_type CHECK, no snapshot columns. Keep the
    // report, folding the extra context into details.
    const legacyDetails =
      [
        target.legacy === target_type ? "" : `[${target_type.slice(0, 40)}]`,
        resolved.reportedUserId ? `author=${resolved.reportedUserId}` : "",
        resolved.snapshot ? `"${resolved.snapshot.slice(0, 500)}"` : "",
        note,
      ]
        .filter(Boolean)
        .join(" ")
        .slice(0, 1000) || null;
    ({ error } = await supabase.from("moderation_reports").insert({
      reporter_id: user.id,
      entity_type: target.legacy,
      entity_id: target_id,
      reason: category,
      details: legacyDetails,
      status: "pending",
    }));
  }
  if (error) {
    console.error("Failed to store moderation report:", error.message);
    throw new ApiError(500, "Could not save your report. Please try again.");
  }

  // D13: the report is saved; a failed hold check must not lose it. The next
  // report checks again, and the stop is in the admin queue either way.
  let hold: AutoHoldResult = { held: false, placed: false, reportCount: 0, huntId: null };
  if (HOLD_CATEGORIES.has(category)) {
    try {
      hold = await checkAutoHold(supabase, target_id);
    } catch (err) {
      console.error("Automatic stop hold check failed:", err instanceof Error ? err.message : err);
    }
  }

  let blocked = false;
  if (body.block === true && resolved.reportedUserId) {
    await blockUser(supabase, user.id, resolved.reportedUserId);
    blocked = true;
  }

  const followUp = async (): Promise<void> => {
    try {
      if (hold.placed && hold.huntId) {
        // The hold alert covers this report: one email, not two.
        await notifyOfStopHold(supabase, {
          findId: target_id,
          huntId: hold.huntId,
          reason: "unsafe_reports",
          reportCount: hold.reportCount,
        });
      } else if (stopSafety) {
        await notifyAdminsOfStopSafetyReport(supabase, { category, findId: target_id });
      } else {
        await notifyModeratorsOfReport(supabase, { category, targetType: target_type });
      }
    } catch (err) {
      console.error("Report follow-up failed:", err);
    }
  };

  return { blocked, stopSafety, held: hold.held, followUp };
}

/** What the player is told after a report. */
export function reportReplyMessage(filed: Pick<FiledReport, "blocked" | "stopSafety">): string {
  if (filed.stopSafety) return "Thanks for telling us. Our team will check this stop.";
  return filed.blocked
    ? "Thanks for reporting. We'll review it, and you won't see this player anymore."
    : "Thanks for reporting. A moderator will review this.";
}
