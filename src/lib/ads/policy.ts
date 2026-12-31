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

export const SPONSOR_INQUIRY_HREF =
  "mailto:sponsors@agenticlearning.one?subject=Findamine%20Sponsored%20Slot";

/**
 * Quiet, text-only House Ads fallback for free 13+ / adult users when no
 * external ad network env vars are configured yet. Never shown to <13 or paid users.
 */
export const HOUSE_ADS: readonly TextAdConfig[] = [
  {
    title: "FacultaStudio — AI-assisted research & course workspace",
    description: "Organize literature, syllabi, and empirical workflows in one place.",
    domain: "facultastudio.com",
    href: "https://facultastudio.com",
  },
  {
    title: "Skilled Graph — Verifiable skills & learning pathways",
    description: "Map competencies and track real-world project mastery.",
    domain: "skilledgraph.com",
    href: "https://skilledgraph.com",
  },
  {
    title: "SEALED Research — Preregistered AI & behavioral studies",
    description: "Transparent field experiments on learning, privacy, and human-AI trust.",
    domain: "sealedresearch.org",
    href: "https://sealedresearch.org",
  },
] as const;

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
export function getHouseAdFallback(seed?: string): TextAdConfig {
  if (!seed) return HOUSE_ADS[0];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return HOUSE_ADS[hash % HOUSE_ADS.length];
}

export function getTextAdForDisplay(seed?: string): TextAdConfig {
  return getEnvTextAdConfig() ?? getHouseAdFallback(seed);
}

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
