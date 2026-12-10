import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { errorResponse, getAuthUser, requireRole } from "@/lib/utils/api-auth";
import { internalError } from "@/lib/utils/internal-error";
import {
  childPhotoSharingEnabled,
  evaluateChildPermission,
  parseConsentScope,
  type ParentalConsentRecordLike,
} from "@/lib/consent/child-permissions";

const ROUTE = "/api/v1/consent/parental";

/**
 * Lists the signed-in parent's child accounts and their parental-consent
 * status, including whether photo sharing is permitted.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    requireRole(user, "parent", "admin");

    const supabase = await createSupabaseServiceClient();
    const { data: children, error: childErr } = await supabase
      .from("users")
      .select("id, display_name, role, status")
      .eq("parent_id", user.id)
      .eq("role", "child")
      .is("deleted_at", null)
      .order("created_at", { ascending: true });

    if (childErr) throw internalError(ROUTE, childErr);
    if (!children || children.length === 0) {
      return Response.json({ children: [] });
    }

    const childIds = children.map((c) => c.id);
    const { data: records, error: recErr } = await supabase
      .from("consent_records")
      .select("id, child_id, consent_type, granted, verified_at, revoked_at, metadata, created_at")
      .eq("consent_type", "parental")
      .in("child_id", childIds)
      .order("created_at", { ascending: false });

    if (recErr) throw internalError(ROUTE, recErr);

    const featureEnabled = childPhotoSharingEnabled();
    const byChild = new Map<string, Array<(typeof records)[number]>>();
    for (const r of records ?? []) {
      if (!r.child_id) continue;
      const list = byChild.get(r.child_id) ?? [];
      list.push(r);
      byChild.set(r.child_id, list);
    }

    const payload = children.map((c) => {
      const childRecords = byChild.get(c.id) ?? [];
      const latest = childRecords[0] ?? null;
      const photoDecision = evaluateChildPermission({
        role: c.role,
        permission: "photo_upload",
        featureEnabled,
        records: childRecords as ParentalConsentRecordLike[],
      });
      const parsed = latest ? parseConsentScope(latest.metadata) : null;
      return {
        id: c.id,
        display_name: c.display_name || "Child account",
        account_status: c.status,
        consent: latest
          ? {
              id: latest.id,
              granted: Boolean(latest.granted),
              verified_at: latest.verified_at,
              revoked_at: latest.revoked_at,
              method: parsed?.method ?? null,
              scopes: parsed?.scopes ?? [],
            }
          : null,
        photo_upload_allowed: photoDecision.allowed,
        photo_upload_reason: photoDecision.reason,
      };
    });

    return Response.json({ children: payload });
  } catch (error) {
    return errorResponse(error);
  }
}
