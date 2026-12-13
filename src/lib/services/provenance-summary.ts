import { createSupabaseServiceClient } from "@/lib/supabase/server";

export interface PublicProvenanceSummary {
  completedHunts: number | null;
  completedStops: number | null;
  pureDiscoveryRatePct: number | null;
  activeExperiments: number | null;
  safetyReportsResolved: number | null;
  updatedAt: string;
}

/**
 * Aggregate, zero-PII app outcomes for the public Research & Provenance Ledger.
 * Fails gracefully when service env vars are absent (e.g., local CI/build).
 */
export async function getPublicProvenanceSummary(): Promise<PublicProvenanceSummary> {
  const updatedAt = new Date().toISOString().slice(0, 10);
  try {
    const supabase = await createSupabaseServiceClient();
    const [sessionsRes, completionsRes, pureRes, studiesRes, feedbackRes] = await Promise.all([
      supabase.from("play_sessions").select("id", { count: "exact", head: true }).eq("status", "completed"),
      supabase.from("find_completions").select("id", { count: "exact", head: true }),
      supabase.from("find_completions").select("id", { count: "exact", head: true }).eq("hint_count", 0),
      supabase.from("treatment_studies").select("id", { count: "exact", head: true }).eq("status", "active"),
      supabase.from("app_feedback").select("id", { count: "exact", head: true }).eq("status", "resolved"),
    ]);

    const completedStops = completionsRes.count ?? null;
    const pureStops = pureRes.count ?? null;
    const pureDiscoveryRatePct =
      completedStops && completedStops > 0 && pureStops != null
        ? Math.round((pureStops / completedStops) * 100)
        : null;

    return {
      completedHunts: sessionsRes.count ?? null,
      completedStops,
      pureDiscoveryRatePct,
      activeExperiments: studiesRes.count ?? null,
      safetyReportsResolved: feedbackRes.count ?? null,
      updatedAt,
    };
  } catch {
    return {
      completedHunts: null,
      completedStops: null,
      pureDiscoveryRatePct: null,
      activeExperiments: null,
      safetyReportsResolved: null,
      updatedAt,
    };
  }
}
