import type { AgeBand } from "@/lib/themes/tokens";
import { ageInYears } from "@/lib/utils/registration";

export interface AdEligibilityInput {
  userId: string | null | undefined;
  role: string | null | undefined;
  ageBand: AgeBand | null | undefined;
  dateOfBirth?: string | null;
  subscriptionPlanKey?: string | null;
  subscriptionStatus?: string | null;
  hasActiveEventPass?: boolean;
  now?: number;
}

export const AD_POLICY_CONFIG = {
  maxAdContentRating: "G" as const,
  /** Only G-rated, family-safe categories are permitted. */
  allowedCategories: ["education", "outdoors", "parks", "museums", "books"] as const,
  blockedCategories: [
    "alcohol",
    "gambling",
    "dating",
    "mature",
    "politics",
    "tobacco",
    "weapons",
  ] as const,
} as const;

export interface TextAdConfig {
  title: string;
  description: string;
  domain: string;
  href: string;
}

/**
 * Strict COPPA + paid-tier ad gate.
 *
 * - Signed-out visitors: false (unknown age; COPPA-safe default)
 * - Registered children / under-13 (`role === "child"`, `primary`/`intermediate`
 *   band, or `dateOfBirth` age < 13): ALWAYS false (zero ads, zero scripts)
 * - Active paid tiers (`creator_pro_*`, `school_district_*`, or active event
 *   pass): false ("Ad-free experience")
 * - Free users age 13+ / adults: true
 */
export function isUnder13OrChild(input: {
  role: string | null | undefined;
  ageBand: AgeBand | null | undefined;
  dateOfBirth?: string | null;
  now?: number;
}): boolean {
  if (input.role === "child") return true;
  if (input.ageBand === "primary" || input.ageBand === "intermediate") return true;
  if (input.dateOfBirth) {
    const age = ageInYears(input.dateOfBirth, input.now ?? Date.now());
    if (Number.isFinite(age) && age < 13) return true;
  }
  return false;
}

export function isPaidAdFreeTier(input: {
  subscriptionPlanKey?: string | null;
  subscriptionStatus?: string | null;
  hasActiveEventPass?: boolean;
}): boolean {
  if (input.hasActiveEventPass) return true;
  const active =
    input.subscriptionStatus === "active" || input.subscriptionStatus === "trialing";
  return Boolean(active && input.subscriptionPlanKey && input.subscriptionPlanKey !== "free");
}

export function canShowAdsForUser(input: AdEligibilityInput): boolean {
  if (!input.userId) return false;
  if (isUnder13OrChild(input)) return false;
  if (isPaidAdFreeTier(input)) return false;
  return true;
}

/**
 * Optional env-configured quiet text-only sponsor card for free 13+ web users.
 * Returns null if no sponsor text is configured.
 */
export function getEnvTextAdConfig(): TextAdConfig | null {
  const title = (process.env.NEXT_PUBLIC_FINDAMINE_TEXT_AD_TITLE ?? "").trim();
  const description = (process.env.NEXT_PUBLIC_FINDAMINE_TEXT_AD_DESC ?? "").trim();
  const domain = (process.env.NEXT_PUBLIC_FINDAMINE_TEXT_AD_DOMAIN ?? "").trim();
  const href = (process.env.NEXT_PUBLIC_FINDAMINE_TEXT_AD_URL ?? "").trim();
  if (!title || !description || !domain || !href.startsWith("https://")) {
    return null;
  }
  return { title, description, domain, href };
}
