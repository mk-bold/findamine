export type PaidPlanKey =
  | "creator_pro_monthly"
  | "creator_pro_yearly"
  | "event_pass"
  | "school_district_yearly";

export type PlanTier = "free" | "creator_pro" | "event_pass" | "school_district";

export interface PlanDefinition {
  tier: PlanTier;
  name: string;
  tagline: string;
  maxPlayersPerHunt: number;
  features: readonly string[];
}

export const FREE_PLAYER_CAP = 15;
export const CREATOR_PRO_PLAYER_CAP = 100;
export const EVENT_PASS_PLAYER_CAP = 150;
export const SCHOOL_DISTRICT_PLAYER_CAP = 500;

export const PLAN_CATALOG: readonly PlanDefinition[] = [
  {
    tier: "free",
    name: "Starter",
    tagline: "Free forever for players and small hunts",
    maxPlayersPerHunt: FREE_PLAYER_CAP,
    features: [
      "Unlimited public & private play for all explorers",
      `Host unlimited hunts up to ${FREE_PLAYER_CAP} players`,
      "GPS check-ins, photo & voice challenges, leaderboards",
    ],
  },
  {
    tier: "creator_pro",
    name: "Creator & Educator Pro",
    tagline: "For teachers, youth leaders, and active hunt hosts",
    maxPlayersPerHunt: CREATOR_PRO_PLAYER_CAP,
    features: [
      `Up to ${CREATOR_PRO_PLAYER_CAP} players per hunt`,
      "Ad-free experience",
      "FindBot AI clue & lesson-aligned hunt generator",
      "Class rosters, team coaching, and hunt analytics",
    ],
  },
  {
    tier: "event_pass",
    name: "One-Time Event Pass",
    tagline: "Single-hunt upgrade with no subscription",
    maxPlayersPerHunt: EVENT_PASS_PLAYER_CAP,
    features: [
      `Up to ${EVENT_PASS_PLAYER_CAP} players for one hunt/event`,
      "Ad-free experience",
      "Great for campus orientations, reunions & youth groups",
      "One-time $29 payment — never auto-renews",
    ],
  },
  {
    tier: "school_district",
    name: "School & District License",
    tagline: "Multi-educator access with FERPA controls",
    maxPlayersPerHunt: SCHOOL_DISTRICT_PLAYER_CAP,
    features: [
      `Up to 10 educator seats & ${SCHOOL_DISTRICT_PLAYER_CAP} players per hunt`,
      "Ad-free experience",
      "Shared school/district hunt & standards library",
      "FERPA school-official compliance & priority support",
    ],
  },
] as const;

export const DEFAULT_STRIPE_PRICES: Record<PaidPlanKey, string> = {
  creator_pro_monthly: "price_1UsR5gARSUfrM0dufCE4RLKU",
  creator_pro_yearly: "price_1UsR5hARSUfrM0duOkbjTjKz",
  event_pass: "price_1UsR5iARSUfrM0dup580Y2na",
  school_district_yearly: "price_1UsR5jARSUfrM0duCF7yDJxK",
};

export function getStripePriceId(planKey: PaidPlanKey): string {
  const envMap: Record<PaidPlanKey, string | undefined> = {
    creator_pro_monthly: process.env.STRIPE_PRICE_CREATOR_PRO_MONTHLY,
    creator_pro_yearly: process.env.STRIPE_PRICE_CREATOR_PRO_YEARLY,
    event_pass: process.env.STRIPE_PRICE_EVENT_PASS,
    school_district_yearly: process.env.STRIPE_PRICE_SCHOOL_DISTRICT_YEARLY,
  };
  return envMap[planKey] || DEFAULT_STRIPE_PRICES[planKey];
}

export function isPaidPlanKey(value: string): value is PaidPlanKey {
  return value in DEFAULT_STRIPE_PRICES;
}

export function checkoutModeForPlan(planKey: PaidPlanKey): "payment" | "subscription" {
  return planKey === "event_pass" ? "payment" : "subscription";
}

export function maxPlayersForSubscription(
  planKey: string | null | undefined,
  status: string | null | undefined,
  hasActiveEventPass = false
): number {
  const active = status === "active" || status === "trialing";
  let cap = FREE_PLAYER_CAP;
  if (active) {
    if (planKey === "school_district_yearly") cap = Math.max(cap, SCHOOL_DISTRICT_PLAYER_CAP);
    else if (planKey === "creator_pro_monthly" || planKey === "creator_pro_yearly") {
      cap = Math.max(cap, CREATOR_PRO_PLAYER_CAP);
    }
  }
  if (hasActiveEventPass) {
    cap = Math.max(cap, EVENT_PASS_PLAYER_CAP);
  }
  return cap;
}
