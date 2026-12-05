import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/utils/logger";

/**
 * Automated retention cleanup (COPPA 2025 Rule written retention schedule):
 *
 * Arrival locations (lat/lng/accuracy in find_completions.metadata) and
 * uploaded stop photos (find_photos + geo-selfies storage objects) are deleted
 * 12 months after a hunt, except de-identified research records kept under
 * the IRB protocol.
 *
 * Safety reports, moderation records, and property-owner removal requests are
 * NOT deleted here; they are kept as a permanent safety and compliance log.
 */

export const PLAY_DATA_RETENTION_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_LIMIT = 200;

export interface RetentionCleanupResult {
  cutoffIso: string;
  photosRemoved: number;
  arrivalsScrubbed: number;
}

export function retentionCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - PLAY_DATA_RETENTION_DAYS * DAY_MS);
}

export async function cleanupExpiredPlayData(
  supabase: SupabaseClient,
  now: Date = new Date()
): Promise<RetentionCleanupResult> {
  const cutoffIso = retentionCutoff(now).toISOString();
  let photosRemoved = 0;
  let arrivalsScrubbed = 0;

  // 1. Delete uploaded stop photos (and their geo-selfies storage objects) older than 12 months.
  const { data: oldPhotos, error: photoQueryError } = await supabase
    .from("find_photos")
    .select("id, storage_ref")
    .lt("created_at", cutoffIso)
    .not("storage_ref", "is", null)
    .limit(BATCH_LIMIT);

  if (photoQueryError) {
    logger.error("retention.photos_query_failed", { error: photoQueryError.message });
  } else if (oldPhotos && oldPhotos.length > 0) {
    const rows = oldPhotos as Array<{ id: string; storage_ref: string | null }>;
    const refs = rows.map((r) => r.storage_ref).filter((p): p is string => typeof p === "string" && p.length > 0);
    if (refs.length > 0) {
      const { error: storageError } = await supabase.storage.from("geo-selfies").remove(refs);
      if (storageError) {
        logger.warn("retention.storage_remove_failed", { error: storageError.message });
      }
    }
    const ids = rows.map((r) => r.id);
    const { error: updateError } = await supabase
      .from("find_photos")
      .update({ storage_ref: null, latitude: null, longitude: null })
      .in("id", ids);
    if (updateError) {
      logger.error("retention.photos_scrub_failed", { error: updateError.message });
    } else {
      photosRemoved = ids.length;
    }
  }

  // 2. Scrub arrival coordinates from find_completions older than 12 months.
  const PAGE_SIZE = 500;
  for (let from = 0; arrivalsScrubbed < BATCH_LIMIT; from += PAGE_SIZE) {
    const { data: oldCompletions, error: compQueryError } = await supabase
      .from("find_completions")
      .select("id, metadata")
      .lt("created_at", cutoffIso)
      .order("created_at", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (compQueryError) {
      logger.error("retention.completions_query_failed", { error: compQueryError.message });
      break;
    }
    const batch = (oldCompletions ?? []) as Array<{ id: string; metadata: Record<string, unknown> | null }>;
    if (batch.length === 0) break;

    for (const row of batch) {
      if (arrivalsScrubbed >= BATCH_LIMIT) break;
      const meta = row.metadata ?? {};
      if (meta.arrival_lat == null && meta.arrival_lng == null && meta.arrival_accuracy == null) continue;
      const scrubbed = {
        ...meta,
        arrival_lat: null,
        arrival_lng: null,
        arrival_accuracy: null,
        location_purged_at: now.toISOString(),
      };
      const { error: scrubError } = await supabase
        .from("find_completions")
        .update({ metadata: scrubbed })
        .eq("id", row.id);
      if (!scrubError) arrivalsScrubbed += 1;
    }

    if (batch.length < PAGE_SIZE) break;
  }

  return { cutoffIso, photosRemoved, arrivalsScrubbed };
}
