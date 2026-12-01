/**
 * Whether terms accepted by an account can be treated as binding (decision
 * D21, Utah Code 13-76, the App Store Accountability Act).
 *
 * From the law's enforcement date, a developer may not rely on a minor's
 * acceptance of its terms unless the app store has verified a parent's
 * consent. This module only decides; it never asks the client. The age and
 * consent signals come from public.account_age_signals (migration 093), which
 * only the server writes. Nothing in the app writes those rows yet: the native
 * Apple Declared Age Range and Google Play Age Signals integration is a
 * follow-up, and a route that took age signals from the client would be
 * spoofable.
 *
 * The result is stored with each teen acceptance (legal_acceptances.metadata)
 * so the record says whether that agreement could bind when it was given. The
 * safety rules apply to everyone either way.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** The day Utah begins enforcing Utah Code 13-76 against developers. */
export const UTAH_APP_STORE_ACT_EFFECTIVE_DATE = "2027-05-06";

/** Midnight at the start of that day in Utah (Mountain Daylight Time, UTC-6). */
export const UTAH_APP_STORE_ACT_EFFECTIVE_AT = new Date(`${UTAH_APP_STORE_ACT_EFFECTIVE_DATE}T00:00:00-06:00`);

export type AgeCategory = "under_13" | "13_15" | "16_17" | "adult" | "unknown";
export type ParentalConsent = "verified" | "not_verified" | "unknown";

/** The columns of an account_age_signals row this decision reads. */
export interface AgeSignal {
  age_category: AgeCategory | string;
  parental_consent: ParentalConsent | string;
  source?: string;
  received_at?: string;
}

export type TermsBindingReason =
  | "adult"
  | "teen_before_app_store_law"
  | "teen_parental_consent_verified"
  | "teen_no_verified_parental_consent"
  | "child_covered_by_adult_agreement";

export interface TermsBinding {
  binding: boolean;
  reason: TermsBindingReason;
  /** The category the decision used: from the store signal when it says the person is a minor, else from the role. */
  treatedAs: "adult" | "teen" | "child";
}

const MINOR_CATEGORIES = new Set<string>(["13_15", "16_17"]);

function toTime(now: Date | number): number {
  return now instanceof Date ? now.getTime() : now;
}

/**
 * Whether terms accepted by this account can be treated as binding.
 *
 * - Adults: yes.
 * - Teens: yes before the enforcement date. On or after it, only when the
 *   latest store signal says a parent's consent is verified.
 * - Children (under 13): never. The parent's or teacher's own agreement, given
 *   when the child account was created (D16), is the one that counts.
 *
 * A store signal that says the person is younger than the role claims wins:
 * an "adult" account the store reports as 13 to 17 is treated as a teen, and
 * one it reports as under 13 as a child. A signal never makes anyone older.
 */
export function termsBindingForAccount(
  role: string | null | undefined,
  signal: AgeSignal | null | undefined,
  now: Date | number = Date.now()
): TermsBinding {
  const category = signal?.age_category;
  let treatedAs: TermsBinding["treatedAs"] =
    role === "child" ? "child" : role === "teen" ? "teen" : "adult";
  if (category === "under_13") treatedAs = "child";
  else if (treatedAs === "adult" && category && MINOR_CATEGORIES.has(category)) treatedAs = "teen";

  if (treatedAs === "child") {
    return { binding: false, reason: "child_covered_by_adult_agreement", treatedAs };
  }
  if (treatedAs === "adult") {
    return { binding: true, reason: "adult", treatedAs };
  }
  if (toTime(now) < UTAH_APP_STORE_ACT_EFFECTIVE_AT.getTime()) {
    return { binding: true, reason: "teen_before_app_store_law", treatedAs };
  }
  return signal?.parental_consent === "verified"
    ? { binding: true, reason: "teen_parental_consent_verified", treatedAs }
    : { binding: false, reason: "teen_no_verified_parental_consent", treatedAs };
}

/**
 * The metadata stored with a teen's acceptance: whether it can bind and why.
 * Empty for adults and children, so their records stay as small as before.
 */
export function minorBindingMetadata(binding: TermsBinding): Record<string, unknown> {
  if (binding.treatedAs !== "teen") return {};
  return { minor_binding: binding.binding, minor_binding_reason: binding.reason };
}

/** The account's most recent store age signal, or null. Throws on a database error. */
export async function latestAgeSignal(supabase: SupabaseClient, userId: string): Promise<AgeSignal | null> {
  const { data, error } = await supabase
    .from("account_age_signals")
    .select("source, age_category, parental_consent, received_at")
    .eq("user_id", userId)
    .order("received_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Could not read age signals: ${error.message}`);
  return ((data ?? [])[0] as AgeSignal | undefined) ?? null;
}
