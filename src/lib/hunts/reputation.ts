/**
 * Creator & clue reputation calculations with anti-fake-rating guards and
 * explicit sample-size context.
 *
 * Off by default (`FINDAMINE_REPUTATION_ENABLED=1`).
 */

export function reputationEnabled(): boolean {
  return process.env.FINDAMINE_REPUTATION_ENABLED === "1";
}

export const MIN_RATINGS_FOR_RANKING = 5;

export type ConfidenceLevel = "insufficient" | "low" | "moderate" | "high";

export interface HuntRatingRow {
  user_id: string;
  rating: number | null;
}

export interface ReputationSummary {
  rating_count: number;
  completion_count: number;
  average_rating: number | null;
  confidence: ConfidenceLevel;
  context_note: string;
}

export function confidenceForCount(count: number): ConfidenceLevel {
  if (count < MIN_RATINGS_FOR_RANKING) return "insufficient";
  if (count < 15) return "low";
  if (count < 40) return "moderate";
  return "high";
}

/**
 * Computes a hunt's reputation summary while:
 * - Excluding ratings from the hunt creator (`user_id === creatorId`).
 * - Excluding ratings from users without a verified session (`eligibleUserIds`).
 * - De-duplicating to at most one rating per user (latest wins).
 * - Withholding an `average_rating` until at least `MIN_RATINGS_FOR_RANKING`
 *   eligible ratings exist, so small samples aren't over-interpreted.
 */
export function computeHuntReputation(input: {
  creatorId: string | null;
  ratings: ReadonlyArray<HuntRatingRow>;
  eligibleUserIds: ReadonlySet<string>;
  completionCount: number;
}): ReputationSummary {
  const byUser = new Map<string, number>();
  for (const r of input.ratings) {
    if (!r.user_id || r.user_id === input.creatorId) continue;
    if (!input.eligibleUserIds.has(r.user_id)) continue;
    if (typeof r.rating !== "number" || r.rating < 1 || r.rating > 5) continue;
    byUser.set(r.user_id, r.rating);
  }

  const count = byUser.size;
  const confidence = confidenceForCount(count);
  if (count < MIN_RATINGS_FOR_RANKING) {
    return {
      rating_count: count,
      completion_count: input.completionCount,
      average_rating: null,
      confidence,
      context_note: `Needs at least ${MIN_RATINGS_FOR_RANKING} verified player ratings before showing an average.`,
    };
  }

  let sum = 0;
  for (const v of byUser.values()) sum += v;
  const avg = Math.round((sum / count) * 10) / 10;

  return {
    rating_count: count,
    completion_count: input.completionCount,
    average_rating: avg,
    confidence,
    context_note: `Based on ${count} verified player ratings across ${input.completionCount} completed runs.`,
  };
}
