import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/utils/logger";
import { totalSolveMs, type TimedCompletion } from "./answer-scoring";

/**
 * Recompute a session's total score and total solve time (the leaderboard
 * tiebreak) from all its completion rows. Used after a scored answer and
 * after a stop is skipped as unsafe (zero points, no time counted).
 */
export async function updateSessionTotals(supabase: SupabaseClient, sessionId: string, huntId: string): Promise<void> {
  const { data: allCompletions } = await supabase
    .from("find_completions")
    .select("score, started_at, arrived_at, created_at, completed_at, metadata")
    .eq("play_session_id", sessionId);
  const rows = (allCompletions || []) as (TimedCompletion & { score: number | null })[];
  const totalScore = rows.reduce((sum, c) => sum + (c.score || 0), 0);
  const { error: totalError } = await supabase
    .from("play_sessions")
    .update({ total_score: totalScore, total_solve_ms: totalSolveMs(rows) })
    .eq("id", sessionId);
  if (totalError) {
    // total_solve_ms comes with migration 085. Without it, still save
    // the score: a missing tiebreak must never cost a player their total.
    logger.warn("play.answer.total_solve_ms_failed", { huntId, error: totalError.message });
    await supabase.from("play_sessions").update({ total_score: totalScore }).eq("id", sessionId);
  }
}
