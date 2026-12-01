/**
 * Email moderators when a new report lands, so reports are acted on within the
 * 24 hours the Terms of Use promise instead of waiting unseen in the queue.
 *
 * The email deliberately carries no reported text or user names — only the
 * category and a link to /admin/moderation — so objectionable content and
 * personal data never sit in inboxes.
 *
 * Alerts are debounced (alert-throttle.ts) so reports or publishes can't be
 * used to flood moderators' inboxes: at most one report alert per
 * REPORT_ALERT_WINDOW_MS, at most one hunt-review alert per hunt per
 * HUNT_ALERT_PER_HUNT_WINDOW_MS and one in total per
 * HUNT_ALERT_GLOBAL_WINDOW_MS. Each email gives the queue's current size, so
 * a suppressed event is still covered by the next one that goes out.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "@/lib/services/email";
import { escapeHtml } from "@/lib/services/auth-emails";
import { MODERATOR_ROLES } from "@/lib/moderation/roles";
import { REVIEWER_ROLES } from "@/lib/hunts/review";
import { reportTargetLabel } from "@/lib/moderation/report-targets";
import { claimAlertSlot } from "@/lib/moderation/alert-throttle";
import { AUTO_HOLD_THRESHOLD, STOP_SAFETY_LABELS, isStopSafetyCategory } from "@/lib/safety/stop-reports";
import { countPendingSafetyItems, type HoldReason } from "@/lib/safety/stop-holds";
import { REMOVAL_REASON_LABELS, isRemovalReason } from "@/lib/safety/removal-requests";
import { SAFETY_REVIEW_NOTIFICATION_TYPE, STOP_HOLD_NOTIFICATION_TYPE } from "@/lib/safety/notification-types";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://findamine.app";

export const REPORT_ALERT_WINDOW_MS = 10 * 60 * 1000;
export const HUNT_ALERT_PER_HUNT_WINDOW_MS = 60 * 60 * 1000;
export const HUNT_ALERT_GLOBAL_WINDOW_MS = 15 * 60 * 1000;
/** Stop safety reports skip the 10-minute report debounce: one email per stop per hour. */
export const STOP_SAFETY_ALERT_PER_STOP_WINDOW_MS = 60 * 60 * 1000;
/** Removal requests email at once; this only stops a burst from flooding inboxes. */
export const REMOVAL_ALERT_WINDOW_MS = 60 * 1000;

const SAFETY_QUEUE_PATH = "/admin/moderation/safety";

const CATEGORY_LABELS: Record<string, string> = {
  mean_hurtful: "Mean or hurtful",
  inappropriate: "Inappropriate",
  spam: "Spam",
  off_topic: "Off topic",
  harassment: "Harassment",
  cheating: "Cheating",
  privacy_violation: "Privacy violation",
  other: "Other",
};

export interface NewReportSummary {
  category: string;
  /** As sent by the client; only ever shown as a known label. */
  targetType: string;
}

/** "There are 3 reports waiting." / "" when the count is unknown. */
function waitingLine(count: number | null, singular: string, plural: string): string {
  if (count === null || count < 1) return "";
  return `<p>There ${count === 1 ? `is 1 ${singular}` : `are ${count} ${plural}`} waiting in the queue.</p>`;
}

export function buildReportAlertEmail(
  report: NewReportSummary,
  pendingCount: number | null = null
): { subject: string; html: string } {
  // Both values come from the client: show only fixed labels, never the raw text.
  const category = CATEGORY_LABELS[report.category] ?? "Other";
  const target = reportTargetLabel(report.targetType);
  const queueUrl = `${SITE_URL}/admin/moderation`;
  return {
    subject: `New Findamine report: ${category}`,
    html: `
      <p>A player reported a <strong>${escapeHtml(target)}</strong> as <strong>${escapeHtml(category)}</strong>.</p>
      ${waitingLine(pendingCount, "report", "reports")}
      <p>Please review it within 24 hours.</p>
      <p><a href="${escapeHtml(queueUrl)}">Open the moderation queue</a></p>
    `,
  };
}

export function buildHuntReviewAlertEmail(pendingCount: number | null = null): { subject: string; html: string } {
  const queueUrl = `${SITE_URL}/admin/moderation/hunts`;
  return {
    subject: "New Findamine hunt waiting for review",
    html: `
      <p>A creator submitted a hunt for the public catalogue.</p>
      ${waitingLine(pendingCount, "hunt", "hunts")}
      <p>Please review it within 24 hours.</p>
      <p><a href="${escapeHtml(queueUrl)}">Open the hunt review queue</a></p>
    `,
  };
}

/** Rows matching `filter` in `table`, or null if the count can't be read. */
async function countPending(
  supabase: SupabaseClient,
  table: "moderation_reports" | "hunts",
  column: string
): Promise<number | null> {
  try {
    let q = supabase.from(table).select("id", { count: "exact", head: true }).eq(column, "pending");
    if (table === "hunts") q = q.is("deleted_at", null);
    const { count, error } = await q;
    return error ? null : count ?? null;
  } catch {
    return null;
  }
}

/**
 * Email every active user holding one of `roles`. Never throws: a failed lookup
 * or send is logged and the caller's work is unaffected.
 */
async function emailActiveUsersWithRoles(
  supabase: SupabaseClient,
  roles: readonly string[],
  email: { subject: string; html: string },
  label: string
): Promise<void> {
  try {
    const { data, error } = await supabase
      .from("users")
      .select("email")
      .in("role", [...roles])
      .is("deleted_at", null);
    if (error) {
      console.error(`${label}: could not load recipients:`, error.message);
      return;
    }

    const recipients = (data ?? [])
      .map((row: { email: string | null }) => row.email)
      .filter((address): address is string => typeof address === "string" && address.includes("@"));
    if (recipients.length === 0) {
      console.error(`${label}: no recipient email addresses on file`);
      return;
    }

    await Promise.all(recipients.map((to) => sendEmail({ to, ...email })));
  } catch (err) {
    console.error(`${label} failed:`, err);
  }
}

/** Alert every active moderator to a new report (at most once per REPORT_ALERT_WINDOW_MS). */
export async function notifyModeratorsOfReport(
  supabase: SupabaseClient,
  report: NewReportSummary
): Promise<void> {
  try {
    if (!(await claimAlertSlot("report", REPORT_ALERT_WINDOW_MS))) return;
  } catch (err) {
    console.error("Report alert throttle failed:", err);
    return;
  }
  const pending = await countPending(supabase, "moderation_reports", "status");
  await emailActiveUsersWithRoles(supabase, MODERATOR_ROLES, buildReportAlertEmail(report, pending), "Report alert");
}

/**
 * Alert every active hunt reviewer that a hunt is waiting in the review queue:
 * at most once per hunt per hour, and once per HUNT_ALERT_GLOBAL_WINDOW_MS overall.
 */
export async function notifyReviewersOfPendingHunt(supabase: SupabaseClient, huntId: string): Promise<void> {
  try {
    if (!(await claimAlertSlot(`hunt-review:${huntId}`, HUNT_ALERT_PER_HUNT_WINDOW_MS))) return;
    if (!(await claimAlertSlot("hunt-review", HUNT_ALERT_GLOBAL_WINDOW_MS))) return;
  } catch (err) {
    console.error("Hunt review alert throttle failed:", err);
    return;
  }
  const pending = await countPending(supabase, "hunts", "review_status");
  await emailActiveUsersWithRoles(supabase, REVIEWER_ROLES, buildHuntReviewAlertEmail(pending), "Hunt review alert");
}

// ── Stop safety (D13, D19) ─────────────────────────────────────
//
// Same rule as the report alert: no reported text, no player or requester
// names, no contact details. Only the kind of item, a count and a link to the
// stop safety queue, where the details are behind the admin sign-in.

type Email = { subject: string; html: string };

const safetyQueueUrl = () => `${SITE_URL}${SAFETY_QUEUE_PATH}`;

function safetyQueueLink(): string {
  return `<p><a href="${escapeHtml(safetyQueueUrl())}">Open the stop safety queue</a></p>`;
}

export function buildStopSafetyReportEmail(category: string, pendingCount: number | null = null): Email {
  const label = isStopSafetyCategory(category) ? STOP_SAFETY_LABELS[category] : "Stop safety";
  return {
    subject: `Findamine stop safety report: ${label}`,
    html: `
      <p>A player reported a hunt stop as <strong>${escapeHtml(label)}</strong>.</p>
      ${waitingLine(pendingCount, "stop safety item", "stop safety items")}
      <p>Please check it as soon as you can.</p>
      ${safetyQueueLink()}
    `,
  };
}

export function buildStopHoldAlertEmail(
  hold: { reason: HoldReason; reportCount: number },
  pendingCount: number | null = null
): Email {
  const why =
    hold.reason === "unsafe_reports"
      ? `${Math.max(hold.reportCount, AUTO_HOLD_THRESHOLD)} players reported the same hunt stop as unsafe or private property.`
      : hold.reason === "removal_request"
        ? "A hunt stop was hidden for a property owner's removal request."
        : "An admin hid a hunt stop for a safety check.";
  return {
    subject: "Findamine hid a stop for a safety check",
    html: `
      <p>${escapeHtml(why)} It is hidden from players until someone reviews it.</p>
      ${waitingLine(pendingCount, "stop safety item", "stop safety items")}
      <p>Please review it, then release it or keep it hidden.</p>
      ${safetyQueueLink()}
    `,
  };
}

/** To the hunt's creator. Says which stop by its number, never who reported it or what they wrote. */
export function buildCreatorStopHoldEmail(hold: {
  reason: HoldReason;
  huntId: string;
  stopNumber: number | null;
}): Email {
  const stop = hold.stopNumber ? `stop ${hold.stopNumber} in one of your hunts` : "a stop in one of your hunts";
  const what =
    hold.reason === "unsafe_reports"
      ? `Players reported that ${stop} may be unsafe or on private property.`
      : hold.reason === "removal_request"
        ? `Someone connected to the property asked us to remove ${stop}.`
        : `Our team is checking ${stop} for safety.`;
  const huntUrl = `${SITE_URL}/dashboard/hunts/${encodeURIComponent(hold.huntId)}`;
  return {
    subject: "A stop in your Findamine hunt is hidden for now",
    html: `
      <p>${escapeHtml(what)} We've hidden it from players while our team looks into it.</p>
      <p>Please check the stop. Make sure it's on public land, safe to reach and open to visitors. If it isn't, move the stop or delete it.</p>
      <p>Players who already finished the stop keep their points.</p>
      <p><a href="${escapeHtml(huntUrl)}">Open your hunt</a></p>
    `,
  };
}

/** "Thursday, December 3, 5:00 PM MST": when the stop must be hidden by. */
export function formatRespondBy(respondBy: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Denver",
    timeZoneName: "short",
  }).format(respondBy);
}

export function buildRemovalRequestAlertEmail(
  request: { reason: string; respondBy: Date },
  pendingCount: number | null = null
): Email {
  const reason = isRemovalReason(request.reason) ? REMOVAL_REASON_LABELS[request.reason] : "Other";
  return {
    subject: "New Findamine removal request",
    html: `
      <p>Someone asked us to remove a hunt stop. Their reason: <strong>${escapeHtml(reason)}</strong>.</p>
      <p>We promised to hide the stop from new players by <strong>${escapeHtml(formatRespondBy(request.respondBy))}</strong>.</p>
      ${waitingLine(pendingCount, "stop safety item", "stop safety items")}
      ${safetyQueueLink()}
    `,
  };
}

interface Recipient {
  id: string;
  email: string | null;
}

/** Active admins (MODERATOR_ROLES). Empty, and logged, when the lookup fails. */
async function activeAdmins(supabase: SupabaseClient, label: string): Promise<Recipient[]> {
  const { data, error } = await supabase
    .from("users")
    .select("id, email")
    .in("role", [...MODERATOR_ROLES])
    .is("deleted_at", null);
  if (error) {
    console.error(`${label}: could not load admins:`, error.message);
    return [];
  }
  return (data ?? []) as Recipient[];
}

async function emailRecipients(recipients: Recipient[], email: Email, label: string): Promise<void> {
  const addresses = recipients
    .map((r) => r.email)
    .filter((address): address is string => typeof address === "string" && address.includes("@"));
  if (addresses.length === 0) {
    console.error(`${label}: no recipient email addresses on file`);
    return;
  }
  await Promise.all(addresses.map((to) => sendEmail({ to, ...email })));
}

interface InAppNotice {
  type: string;
  title: string;
  body: string;
  entity_type: string;
  entity_id: string;
}

/** Bell notifications. Best effort: a failure is logged, never thrown. */
async function notifyInApp(supabase: SupabaseClient, userIds: string[], notice: InAppNotice, label: string) {
  if (userIds.length === 0) return;
  const { error } = await supabase.from("notifications").insert(userIds.map((user_id) => ({ user_id, ...notice })));
  if (error) console.error(`${label}: in-app notification failed:`, error.message);
}

// The bell maps these to links (lib/services/notification-href.ts).
export { SAFETY_REVIEW_NOTIFICATION_TYPE, STOP_HOLD_NOTIFICATION_TYPE };

async function alertAdmins(
  supabase: SupabaseClient,
  email: Email,
  notice: InAppNotice,
  label: string
): Promise<void> {
  try {
    const admins = await activeAdmins(supabase, label);
    await Promise.all([
      emailRecipients(admins, email, label),
      notifyInApp(supabase, admins.map((a) => a.id), notice, label),
    ]);
  } catch (err) {
    console.error(`${label} failed:`, err);
  }
}

/**
 * A stop safety report: email admins at once, with no 10-minute debounce, but
 * at most once per stop per STOP_SAFETY_ALERT_PER_STOP_WINDOW_MS.
 */
export async function notifyAdminsOfStopSafetyReport(
  supabase: SupabaseClient,
  report: { category: string; findId: string }
): Promise<void> {
  try {
    if (!(await claimAlertSlot(`stop-safety:${report.findId}`, STOP_SAFETY_ALERT_PER_STOP_WINDOW_MS))) return;
  } catch (err) {
    console.error("Stop safety alert throttle failed:", err);
    return;
  }
  const pending = await countPendingSafetyItems(supabase);
  const label = isStopSafetyCategory(report.category) ? STOP_SAFETY_LABELS[report.category] : "Stop safety";
  await alertAdmins(
    supabase,
    buildStopSafetyReportEmail(report.category, pending),
    {
      type: SAFETY_REVIEW_NOTIFICATION_TYPE,
      title: `Stop safety report: ${label}`,
      body: "A player reported a hunt stop. Open the stop safety queue to review it.",
      entity_type: "find",
      entity_id: report.findId,
    },
    "Stop safety alert"
  );
}

/** The stop's number in its hunt's creator order (1-based), or null. */
async function stopNumber(supabase: SupabaseClient, huntId: string, findId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from("finds")
    .select("id, sort_order")
    .eq("hunt_id", huntId)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true });
  if (error) return null;
  const index = ((data ?? []) as { id: string }[]).findIndex((f) => f.id === findId);
  return index >= 0 ? index + 1 : null;
}

/** Tell the hunt's creator, by email and in the app (a child account gets only the in-app notice). */
async function notifyCreatorOfHold(
  supabase: SupabaseClient,
  hold: { findId: string; huntId: string; reason: HoldReason }
): Promise<void> {
  const label = "Creator stop hold notice";
  try {
    const { data: hunt } = await supabase.from("hunts").select("created_by").eq("id", hold.huntId).maybeSingle();
    const creatorId = (hunt as { created_by?: string | null } | null)?.created_by;
    if (!creatorId) return;
    const { data: creator } = await supabase
      .from("users")
      .select("id, email, role, deleted_at")
      .eq("id", creatorId)
      .maybeSingle();
    const row = creator as { id: string; email: string | null; role: string | null; deleted_at: string | null } | null;
    if (!row || row.deleted_at) return;

    const number = await stopNumber(supabase, hold.huntId, hold.findId);
    const email = buildCreatorStopHoldEmail({ reason: hold.reason, huntId: hold.huntId, stopNumber: number });
    const stop = number ? `Stop ${number}` : "A stop";
    await Promise.all([
      row.role !== "child" && row.email?.includes("@") ? sendEmail({ to: row.email, ...email }) : Promise.resolve(),
      notifyInApp(
        supabase,
        [row.id],
        {
          type: STOP_HOLD_NOTIFICATION_TYPE,
          title: "A stop in your hunt is hidden for now",
          body: `${stop} is hidden from players while our team checks it. Please make sure it's safe and open to visitors.`,
          entity_type: "hunt",
          entity_id: hold.huntId,
        },
        label
      ),
    ]);
  } catch (err) {
    console.error(`${label} failed:`, err);
  }
}

/**
 * A stop was just held. Automatic holds (two unsafe reports) alert admins;
 * every new hold tells the hunt's creator. Never throws.
 */
export async function notifyOfStopHold(
  supabase: SupabaseClient,
  hold: { findId: string; huntId: string; reason: HoldReason; reportCount: number }
): Promise<void> {
  const tasks: Promise<void>[] = [notifyCreatorOfHold(supabase, hold)];
  if (hold.reason === "unsafe_reports") {
    tasks.push(
      (async () => {
        const pending = await countPendingSafetyItems(supabase);
        await alertAdmins(
          supabase,
          buildStopHoldAlertEmail(hold, pending),
          {
            type: SAFETY_REVIEW_NOTIFICATION_TYPE,
            title: "A stop was hidden for a safety check",
            body: "Players reported the same stop as unsafe or private property. Review it in the stop safety queue.",
            entity_type: "find",
            entity_id: hold.findId,
          },
          "Stop hold alert"
        );
      })()
    );
  }
  await Promise.all(tasks);
}

/** A new removal request (D19): email admins at once (one per REMOVAL_ALERT_WINDOW_MS at most). */
export async function notifyAdminsOfRemovalRequest(
  supabase: SupabaseClient,
  request: { id: string; reason: string; respondBy: Date }
): Promise<void> {
  try {
    if (!(await claimAlertSlot("removal-request", REMOVAL_ALERT_WINDOW_MS))) return;
  } catch (err) {
    console.error("Removal request alert throttle failed:", err);
    return;
  }
  const pending = await countPendingSafetyItems(supabase);
  await alertAdmins(
    supabase,
    buildRemovalRequestAlertEmail(request, pending),
    {
      type: SAFETY_REVIEW_NOTIFICATION_TYPE,
      title: "New removal request",
      body: `Someone asked us to remove a hunt stop. Hide it or answer by ${formatRespondBy(request.respondBy)}.`,
      entity_type: "removal_request",
      entity_id: request.id,
    },
    "Removal request alert"
  );
}
