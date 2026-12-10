import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser, requireRole } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { logger } from "@/lib/utils/logger";

const ROUTE = "/api/v1/consent/parental/revoke";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Revokes parental consent for a linked child account and removes any
 * server-stored stop photos for that child so revocation takes effect
 * immediately for both future uploads and existing shared media.
 */
export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    requireRole(user, "parent", "admin");

    const body = (await request.json().catch(() => null)) as { child_id?: unknown; reason?: unknown } | null;
    const childId = typeof body?.child_id === "string" ? body.child_id.trim() : "";
    if (!UUID_PATTERN.test(childId)) {
      throw new ApiError(400, "Valid child_id is required");
    }

    const supabase = await createSupabaseServiceClient();
    const { data: child, error: childErr } = await supabase
      .from("users")
      .select("id, parent_id, role")
      .eq("id", childId)
      .is("deleted_at", null)
      .maybeSingle();

    if (childErr) throw internalError(ROUTE, childErr);
    if (!child) throw new ApiError(404, "Child account not found");
    if (child.role !== "child") {
      throw new ApiError(400, "Target account is not a child account");
    }

    if (user.role !== "admin" && child.parent_id !== user.id) {
      throw new ApiError(403, "You can only revoke consent for your own child accounts");
    }

    const nowIso = new Date().toISOString();
    const { data: revokedRows, error: revokeErr } = await supabase
      .from("consent_records")
      .update({
        granted: false,
        revoked_at: nowIso,
      })
      .eq("consent_type", "parental")
      .eq("child_id", childId)
      .is("revoked_at", null)
      .select("id");

    if (revokeErr) throw internalError(ROUTE, revokeErr);

    // Clean up any server-stored stop photos if any ever existed for this child.
    let photosRemoved = 0;
    const { data: storedPhotos, error: photoLookupErr } = await supabase
      .from("find_photos")
      .select("id, storage_ref")
      .eq("uploaded_by", childId)
      .not("storage_ref", "is", null);

    if (photoLookupErr) throw internalError(ROUTE, photoLookupErr);

    const refs = (storedPhotos ?? [])
      .map((p) => p.storage_ref)
      .filter((r): r is string => typeof r === "string" && r.length > 0);

    if (refs.length > 0) {
      const { error: storageRemoveErr } = await supabase.storage
        .from("geo-selfies")
        .remove(refs);
      if (storageRemoveErr) {
        // Retain storage_ref so retries can still clean up unremoved objects.
        throw internalError(ROUTE, storageRemoveErr);
      }
      const { error: photoUpdateErr } = await supabase
        .from("find_photos")
        .update({ storage_ref: null, local_only: true })
        .eq("uploaded_by", childId)
        .not("storage_ref", "is", null);
      if (photoUpdateErr) throw internalError(ROUTE, photoUpdateErr);
      photosRemoved = refs.length;
    }

    logger.info("consent.parental.revoked", {
      actorId: user.id,
      childId,
      recordsRevoked: revokedRows?.length ?? 0,
      photosRemoved,
    });

    return Response.json({
      ok: true,
      revoked_at: nowIso,
      records_revoked: revokedRows?.length ?? 0,
      photos_removed: photosRemoved,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
