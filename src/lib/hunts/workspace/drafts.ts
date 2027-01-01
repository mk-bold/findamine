import type { SupabaseClient } from "@supabase/supabase-js";
import { stopCountLabel, updatedLabel } from "@/app/(app)/dashboard/hunts/hunt-list-format";
import type { DraftSummary } from "@/components/hunts/workspace/start-hunt";
import { logger } from "@/lib/utils/logger";

const SHOWN = 5;

/** This person's most recently edited drafts, for "Pick up where you left off". Empty when the lookup fails. */
export async function recentDrafts(db: SupabaseClient, userId: string, now = new Date()): Promise<DraftSummary[]> {
  const { data, error } = await db
    .from("hunts")
    .select("id, title, updated_at, finds(id, deleted_at)")
    .eq("created_by", userId)
    .eq("status", "draft")
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(SHOWN);
  if (error) {
    logger.warn("hunt_workspace.drafts_failed", { userId, error: error.message });
    return [];
  }
  return (data ?? []).map((hunt) => {
    const stops = ((hunt.finds ?? []) as { deleted_at: string | null }[]).filter((f) => !f.deleted_at).length;
    const edited = updatedLabel(hunt.updated_at, now).replace("Updated", "edited");
    return { id: hunt.id, title: hunt.title, detail: [stopCountLabel(stops), edited].filter(Boolean).join(", ") };
  });
}
