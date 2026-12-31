import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { trackEvent } from "@/lib/utils/track-event";
import { runAfter } from "@/lib/utils/run-after";
import { WITHDRAWN_META_KEY } from "@/lib/utils/conditions";
import { getParticipationStatus } from "@/lib/services/participant-conditions";

type Db = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/**
 * Stamp `research_withdrawn_at`, confirming it survived. `users.metadata` is a
 * read-modify-write column, so a concurrent writer (a profile save, a scheme
 * choice) can clobber the key; re-reading and retrying closes that window.
 * Returns whether the key is in place.
 */
async function stampWithdrawal(supabase: Db, userId: string, now: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await supabase.from("users").select("metadata").eq("id", userId).maybeSingle();
    const meta = (data?.metadata || {}) as Record<string, unknown>;
    if (typeof meta[WITHDRAWN_META_KEY] === "string") return true;
    await supabase
      .from("users")
      .update({ metadata: { ...meta, [WITHDRAWN_META_KEY]: now } })
      .eq("id", userId);
  }
  const { data } = await supabase.from("users").select("metadata").eq("id", userId).maybeSingle();
  return typeof ((data?.metadata || {}) as Record<string, unknown>)[WITHDRAWN_META_KEY] === "string";
}

export interface WithdrawalResult {
  status: "not_enrolled" | "already_withdrawn" | "withdrawn";
  withdrawn: number;
}

/**
 * Participant withdrawal from the research study (honors the consent promise
 * "you may withdraw at any time").
 *
 * - Marks every active enrollment `withdrawn_at` = now. This excludes the user
 *   from the snapshot/survey/reengagement crons and from the research export
 *   (all filter `withdrawn_at IS NULL`), and prevents re-enrollment (the
 *   enrollment service short-circuits on an existing enrollment row).
 * - Tears down referral links involving the user so ongoing minion payouts stop
 *   (awardReferralPoints finds no link → no further credit either direction).
 * - Closes out unanswered survey deliveries so nothing keeps asking for them.
 *
 * The user keeps using Findamine; study data collection stops and their crew
 * links are gone. Someone who was never enrolled has nothing to withdraw from:
 * this changes nothing for them (in particular it leaves their crew alone)
 * and says so. A repeat call by a withdrawn participant is likewise a no-op.
 */
export async function withdrawFromStudy(supabase: Db, userId: string): Promise<WithdrawalResult> {
  const now = new Date().toISOString();

  const status = await getParticipationStatus(userId, supabase);
  if (status === "none") {
    return { status: "not_enrolled", withdrawn: 0 };
  }
  if (status === "withdrawn") {
    // Already done. Re-assert the stop key only (idempotent); never tear down
    // crew links the user has formed since withdrawing.
    await stampWithdrawal(supabase, userId, now);
    return { status: "already_withdrawn", withdrawn: 0 };
  }

  // Order matters. Turning the manipulations off comes first: every storyline
  // switch reads this key (levelFromMetadata falls back once it is set), so if
  // anything below fails the participant is at worst still counted as
  // enrolled — never still manipulated. The assignment stays on record.
  const stopped = await stampWithdrawal(supabase, userId, now);

  const { data: withdrawn } = await supabase
    .from("study_enrollments")
    .update({ withdrawn_at: now })
    .eq("user_id", userId)
    .is("withdrawn_at", null)
    .select("id, study_id");

  // Keep treatment_studies.current_sample_size meaning "currently enrolled":
  // enrollment and manual randomization set it to this same count, so without
  // a refresh here it would stay one too high until the next person enrolls.
  for (const studyId of new Set((withdrawn || []).map((w) => w.study_id as string))) {
    const { count } = await supabase
      .from("study_enrollments")
      .select("*", { count: "exact", head: true })
      .eq("study_id", studyId)
      .is("withdrawn_at", null);
    await supabase
      .from("treatment_studies")
      .update({ current_sample_size: count || 0 })
      .eq("id", studyId);
  }

  // Stop referral payouts in both directions (recruiter or minion).
  await supabase.from("minion_links").delete().eq("recruiter_id", userId);
  await supabase.from("minion_links").delete().eq("minion_id", userId);

  // Close out unanswered surveys so the surveys list, the navbar badge and
  // the reminder cron stop asking a withdrawn participant for them.
  const { data: closed } = await supabase
    .from("survey_deliveries")
    .update({ status: "abandoned" })
    .eq("user_id", userId)
    .in("status", ["pending", "opened"])
    .select("id");

  runAfter("track_study_withdrawn", () =>
    trackEvent({
      userId,
      eventType: "study_withdrawn",
      payload: {
        enrollments_withdrawn: (withdrawn || []).length,
        manipulations_stopped: stopped,
        deliveries_closed: (closed || []).length,
      },
    })
  );

  return { status: "withdrawn", withdrawn: (withdrawn || []).length };
}
