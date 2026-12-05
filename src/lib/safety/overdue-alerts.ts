import type { SupabaseClient } from "@supabase/supabase-js";
import { CONTACT_EMAIL } from "@/lib/constants/legal";
import { sendEmail } from "@/lib/services/email";
import { logger } from "@/lib/utils/logger";

const MISSING_TABLE_OR_COL = new Set(["42P01", "PGRST205", "42703"]);

export interface OverdueAlertResult {
  overdueCount: number;
  alertedCount: number;
}

/**
 * Finds pending property-owner removal requests whose 2-business-day
 * `respond_by` deadline has passed and sends one admin alert email to
 * `CONTACT_EMAIL` for requests that haven't been alerted yet.
 */
export async function alertOverdueRemovalRequests(
  supabase: SupabaseClient,
  options: { now?: Date; siteUrl?: string; mailer?: typeof sendEmail } = {}
): Promise<OverdueAlertResult> {
  const now = options.now ?? new Date();
  const siteUrl = options.siteUrl ?? (process.env.NEXT_PUBLIC_SITE_URL || "https://findamine.app");
  const mailer = options.mailer ?? sendEmail;
  const nowIso = now.toISOString();

  const { data, error } = await supabase
    .from("removal_requests")
    .select("id, respond_by, reason, created_at, overdue_alerted_at")
    .eq("status", "pending")
    .lt("respond_by", nowIso)
    .is("overdue_alerted_at", null)
    .order("respond_by", { ascending: true })
    .limit(50);

  if (error) {
    if (MISSING_TABLE_OR_COL.has(error.code ?? "")) {
      return { overdueCount: 0, alertedCount: 0 };
    }
    logger.error("safety_alerts.removal_query_failed", { error: error.message });
    return { overdueCount: 0, alertedCount: 0 };
  }

  const overdue = (data ?? []) as Array<{ id: string; respond_by: string; reason: string; created_at: string }>;
  if (overdue.length === 0) {
    return { overdueCount: 0, alertedCount: 0 };
  }

  const count = overdue.length;
  const oldestDue = overdue[0].respond_by;
  const link = `${siteUrl}/admin/moderation/safety`;
  const result = await mailer({
    to: CONTACT_EMAIL,
    subject: `Findamine: ${count} removal ${count === 1 ? "request is" : "requests are"} past the 2-business-day deadline`,
    html: [
      `<p>${count} property-owner removal ${count === 1 ? "request has" : "requests have"} passed the 2-business-day target (oldest due: ${oldestDue}).</p>`,
      `<p><a href="${link}">Open the safety queue</a> to hide the stop or close the request.</p>`,
    ].join(""),
  });

  if (!result.success) {
    logger.error("safety_alerts.email_failed", { error: result.error });
    return { overdueCount: count, alertedCount: 0 };
  }

  const ids = overdue.map((r) => r.id);
  const { error: updateError } = await supabase
    .from("removal_requests")
    .update({ overdue_alerted_at: nowIso })
    .in("id", ids);
  if (updateError) {
    logger.error("safety_alerts.stamp_failed", { error: updateError.message });
  }

  return { overdueCount: count, alertedCount: count };
}
