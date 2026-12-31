import { NextRequest, after } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { requireHuntBuilder } from "@/lib/hunts/builder-access";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { generalLimiter } from "@/lib/utils/rate-limit";
import { internalError } from "@/lib/utils/internal-error";
import { isReviewer } from "@/lib/hunts/review";
import { notifyReviewersOfPendingHunt } from "@/lib/moderation/notify";
import { getOpenHold } from "@/lib/safety/stop-holds";
import { sendEmail } from "@/lib/services/email";
import { CONTACT_EMAIL } from "@/lib/constants/legal";
import { logger } from "@/lib/utils/logger";

const ROUTE = "/api/v1/hunts/[id]/appeal";
const MAX_NOTE = 500;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://findamine.app";

/**
 * POST /api/v1/hunts/[id]/appeal
 *
 * Lets a creator ask reviewers for another look when:
 *   1. Their hunt was rejected (`find_id` omitted): returns `review_status` to
 *      "pending" with `metadata.review_appeal` so it re-enters the review queue.
 *   2. One of their stops is hidden on `stop_safety_holds` (`find_id` set):
 *      records `appeal_note` / `appealed_at` on the open hold and alerts the
 *      safety team.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertTrustedOrigin(request);
    const { id } = await params;
    // Asking again puts a rejected hunt back in the review queue, which is
    // submitting it for publication, so it needs building access too.
    const user = await requireHuntBuilder(await getAuthUser(request));
    await generalLimiter.check(request, user.id);

    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const findId = typeof body.find_id === "string" && body.find_id.trim() ? body.find_id.trim() : null;
    if (findId && !UUID_RE.test(findId)) {
      throw new ApiError(400, "Invalid stop id");
    }
    const rawNote = typeof body.note === "string" ? body.note.trim() : "";
    if (rawNote.length > MAX_NOTE) {
      throw new ApiError(400, `Keep your note under ${MAX_NOTE} characters.`);
    }
    const note = rawNote || null;

    const supabase = await createSupabaseServiceClient();
    const { data: hunt, error: huntError } = await supabase
      .from("hunts")
      .select("id, title, created_by, status, review_status, review_reason, metadata")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();

    if (huntError) throw internalError(ROUTE, huntError);
    if (!hunt) throw new ApiError(404, "Hunt not found");
    if (hunt.created_by !== user.id && !isReviewer(user.role)) {
      throw new ApiError(403, "You can only ask for another look on your own hunts.");
    }

    const nowIso = new Date().toISOString();

    if (findId) {
      const { data: find } = await supabase
        .from("finds")
        .select("id")
        .eq("id", findId)
        .eq("hunt_id", id)
        .is("deleted_at", null)
        .maybeSingle();
      if (!find) throw new ApiError(404, "Stop not found in this hunt");

      const hold = await getOpenHold(supabase, findId);
      if (!hold) throw new ApiError(409, "This stop isn't hidden right now.");

      const { error: holdUpdateError } = await supabase
        .from("stop_safety_holds")
        .update({ appeal_note: note, appealed_at: nowIso, appealed_by: user.id })
        .eq("id", hold.id);
      if (holdUpdateError) {
        if (holdUpdateError.code !== "42703") {
          throw internalError(ROUTE, holdUpdateError, "Couldn't send your request. Please try again.");
        }
        logger.warn("hunt_appeal.hold_columns_missing", { huntId: id, findId });
      }

      after(() =>
        sendEmail({
          to: CONTACT_EMAIL,
          subject: "Findamine: creator asked for another look at a hidden stop",
          html: [
            `<p>A hunt creator asked for another look at a hidden stop in "${String(hunt.title || "untitled hunt").replace(/[<>&]/g, "")}".</p>`,
            `<p><a href="${SITE_URL}/admin/moderation/safety">Open the safety queue</a></p>`,
          ].join(""),
        }).catch((err) => logger.warn("hunt_appeal.email_failed", { error: String(err) }))
      );

      return Response.json({ ok: true, kind: "stop", find_id: findId, appealed_at: nowIso });
    }

    if (hunt.status === "draft") {
      throw new ApiError(409, "Submit this draft for review when you're ready.");
    }
    if (hunt.review_status !== "rejected") {
      throw new ApiError(409, "Only a hunt that wasn't approved can be sent back for another look.");
    }

    const existingMeta = (hunt.metadata as Record<string, unknown> | null) ?? {};
    const nextMeta = {
      ...existingMeta,
      review_appeal: {
        note,
        appealed_at: nowIso,
        appealed_by: user.id,
        previous_reason: hunt.review_reason ?? null,
      },
    };

    const { error: updateError } = await supabase
      .from("hunts")
      .update({
        review_status: "pending",
        review_submitted_at: nowIso,
        metadata: nextMeta,
      })
      .eq("id", id)
      .eq("review_status", "rejected");

    if (updateError) throw internalError(ROUTE, updateError, "Couldn't send your request. Please try again.");

    after(() => notifyReviewersOfPendingHunt(supabase, id));

    return Response.json({ ok: true, kind: "hunt", review_status: "pending", appealed_at: nowIso });
  } catch (error) {
    return errorResponse(error);
  }
}
