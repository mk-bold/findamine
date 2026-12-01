/**
 * Server-written agreement records (migration 093).
 *
 *   legal_acceptances        one row per agreement to a document version:
 *                            sign-up (D2), re-acceptance (D3), the creator
 *                            agreement, a child-supervision agreement (D16).
 *   safety_acknowledgements  one row per per-hunt safety briefing tap (D4).
 *
 * Only API routes write these, with the service role; the tables refuse
 * inserts from anon and authenticated clients. Nothing here stores an IP
 * address, device id or location.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type LegalDocument = "terms" | "privacy" | "creator_agreement" | "child_supervision";
export type AcceptanceMethod = "signup" | "reaccept" | "creator_first_hunt" | "register_child" | "admin_import";

export interface LegalAcceptanceInput {
  userId: string;
  document: LegalDocument;
  version: string;
  method: AcceptanceMethod;
  /** The person confirmed they are 18 or older (parent, teacher and creator sign-ups, D2). */
  ageConfirmedAdult?: boolean;
  /** For child_supervision: the child account the agreement covers. */
  subjectUserId?: string | null;
  /** Small, non-identifying context (platform, account role). */
  metadata?: Record<string, unknown>;
}

export interface LegalAcceptanceRow {
  document: LegalDocument;
  version: string;
  method: AcceptanceMethod;
  accepted_at: string;
}

/** Record agreements. Throws on a database error so the caller can refuse to go on. */
export async function recordLegalAcceptances(
  supabase: SupabaseClient,
  inputs: ReadonlyArray<LegalAcceptanceInput>
): Promise<void> {
  if (inputs.length === 0) return;
  const rows = inputs.map((input) => ({
    user_id: input.userId,
    document: input.document,
    version: input.version,
    method: input.method,
    age_confirmed_adult: input.ageConfirmedAdult === true,
    subject_user_id: input.subjectUserId ?? null,
    metadata: input.metadata ?? {},
  }));
  const { error } = await supabase.from("legal_acceptances").insert(rows);
  if (error) throw new Error(`Could not record agreement: ${error.message}`);
}

/** The user's most recent acceptance of a document, or null. */
export async function latestAcceptance(
  supabase: SupabaseClient,
  userId: string,
  document: LegalDocument
): Promise<LegalAcceptanceRow | null> {
  const { data, error } = await supabase
    .from("legal_acceptances")
    .select("document, version, method, accepted_at")
    .eq("user_id", userId)
    .eq("document", document)
    .order("accepted_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Could not read agreements: ${error.message}`);
  return ((data ?? [])[0] as LegalAcceptanceRow | undefined) ?? null;
}

/**
 * Versions are ISO dates ("2026-11-14"), so string order is date order.
 * True when `accepted` is at least `required`.
 */
export function versionAtLeast(accepted: string | null | undefined, required: string): boolean {
  if (typeof accepted !== "string" || !accepted) return false;
  return accepted >= required;
}

export type SafetyVariant = "adult" | "teen" | "child";
export type SafetyAckContext = "new_session" | "resume";

export interface SafetyAcknowledgementInput {
  userId: string;
  huntId: string;
  playSessionId: string | null;
  noticeVersion: number;
  termsVersion: string;
  variant: SafetyVariant;
  context: SafetyAckContext;
  /** The hunt-specific lines that were shown (see lib/play/safety.ts BriefingFacts). */
  shown: Record<string, unknown>;
}

/** Record one briefing tap. Throws on a database error. */
export async function recordSafetyAcknowledgement(
  supabase: SupabaseClient,
  input: SafetyAcknowledgementInput
): Promise<{ acknowledged_at: string }> {
  const { data, error } = await supabase
    .from("safety_acknowledgements")
    .insert({
      user_id: input.userId,
      hunt_id: input.huntId,
      play_session_id: input.playSessionId,
      notice_version: input.noticeVersion,
      terms_version: input.termsVersion,
      variant: input.variant,
      context: input.context,
      shown: input.shown,
    })
    .select("acknowledged_at")
    .single();
  if (error || !data) throw new Error(`Could not record safety acknowledgement: ${error?.message ?? "no row"}`);
  return data as { acknowledged_at: string };
}
