import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser, requireRole } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { isUuid } from "@/lib/hunts/cover-image";
import { isBuilderGrantable, isBuilderStaff } from "@/lib/hunts/builder-rules";
import { writeAudit } from "../../_lib/audit";

const ROUTE = "/api/v1/admin/hunt-builders/[userId]";
const GRANT = "source, granted_at, revoked_at";
const FAILED = "Couldn't change that person's access. Please try again.";

type Params = { params: Promise<{ userId: string }> };

/** Origin, admin role and a well-formed id, shared by PUT and DELETE. */
async function authorize(request: NextRequest, params: Params["params"]) {
  assertTrustedOrigin(request);
  const { userId } = await params;
  const admin = await getAuthUser(request);
  requireRole(admin, "admin");
  if (!isUuid(userId)) throw new ApiError(404, "User not found");
  return { admin, userId, supabase: await createSupabaseServiceClient() };
}

/**
 * PUT /api/v1/admin/hunt-builders/:userId (admins only): give access, or
 * restore it after it was revoked. The person's role does not change. Someone
 * who already has access keeps the grant they have.
 */
export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const { admin, userId, supabase } = await authorize(request, params);

    const { data: person, error: personError } = await supabase
      .from("users")
      .select("id, role")
      .eq("id", userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (personError) throw internalError(ROUTE, personError, FAILED);
    if (!person) throw new ApiError(404, "User not found");
    if (isBuilderStaff(person.role)) throw new ApiError(400, "Admins and researchers can always build hunts.");
    if (!isBuilderGrantable(person.role)) {
      throw new ApiError(400, "Only adult, parent, teacher and hunt creator accounts can build hunts.");
    }

    const { data: existing, error: existingError } = await supabase
      .from("hunt_builder_grants")
      .select(GRANT)
      .eq("user_id", userId)
      .maybeSingle();
    if (existingError) throw internalError(ROUTE, existingError, FAILED);
    if (existing && existing.revoked_at === null) return Response.json({ grant: existing });

    const { data: grant, error } = await supabase
      .from("hunt_builder_grants")
      .upsert(
        {
          user_id: userId,
          source: "admin",
          invite_id: null,
          granted_by: admin.id,
          granted_at: new Date().toISOString(),
          revoked_at: null,
          revoked_by: null,
        },
        { onConflict: "user_id" }
      )
      .select(GRANT)
      .single();
    if (error) throw internalError(ROUTE, error, FAILED);

    await writeAudit(supabase, {
      user_id: admin.id,
      action: existing ? "update" : "create",
      entity_type: "hunt_builder_grant",
      entity_id: userId,
      new_values: { op: existing ? "hunt_builder_restore" : "hunt_builder_grant" },
    });
    return Response.json({ grant });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * DELETE /api/v1/admin/hunt-builders/:userId (admins only): turn access off,
 * from the person's next request. Their role, hunts and players' games are not
 * touched. The grant row stays, marked revoked, so an old invite code can't
 * bring the access back.
 */
export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { admin, userId, supabase } = await authorize(request, params);

    const { data: revoked, error } = await supabase
      .from("hunt_builder_grants")
      .update({ revoked_at: new Date().toISOString(), revoked_by: admin.id })
      .eq("user_id", userId)
      .is("revoked_at", null)
      .select(GRANT)
      .maybeSingle();
    if (error) throw internalError(ROUTE, error, FAILED);

    if (!revoked) {
      const { data: existing, error: readError } = await supabase
        .from("hunt_builder_grants")
        .select(GRANT)
        .eq("user_id", userId)
        .maybeSingle();
      if (readError) throw internalError(ROUTE, readError, FAILED);
      if (!existing) throw new ApiError(404, "This person doesn't have hunt building access.");
      return Response.json({ grant: existing });
    }

    await writeAudit(supabase, {
      user_id: admin.id,
      action: "update",
      entity_type: "hunt_builder_grant",
      entity_id: userId,
      new_values: { op: "hunt_builder_revoke" },
    });
    return Response.json({ grant: revoked });
  } catch (error) {
    return errorResponse(error);
  }
}
