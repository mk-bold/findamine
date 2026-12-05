import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, requireRole, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { asksFullName } from "@/lib/utils/registration";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertTrustedOrigin(request);
    const { id } = await params;
    const user = await getAuthUser(request);
    requireRole(user, "admin", "researcher");

    const supabase = await createSupabaseServiceClient();

    const { data, error } = await supabase
      .from("users")
      .select("id, display_name, email, role, status, avatar_url, created_at, metadata, profile_visibility")
      .eq("id", id)
      .single();

    if (error || !data) throw new ApiError(404, "User not found");

    // age_band is a user_profiles column (effective_band); selecting it from
    // `users` failed this whole query, so the route 404'd on every user.
    const { data: bandRow } = await supabase
      .from("user_profiles")
      .select("effective_band")
      .eq("user_id", id)
      .maybeSingle();

    return Response.json({ user: { ...data, age_band: bandRow?.effective_band ?? null } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertTrustedOrigin(request);
    const { id } = await params;
    const user = await getAuthUser(request);
    requireRole(user, "admin");

    const body = await request.json();
    const supabase = await createSupabaseServiceClient();

    const validRoles = ["child", "teen", "adult", "parent", "teacher", "hunt_creator", "admin", "researcher"];
    const validStatuses = ["active", "inactive", "suspended", "banned", "pending_consent"];

    const updates: Record<string, unknown> = {};
    if (body.role !== undefined) {
      if (!validRoles.includes(body.role)) throw new ApiError(400, "Invalid role");
      updates.role = body.role;
    }
    if (body.status !== undefined) {
      if (!validStatuses.includes(body.status)) throw new ApiError(400, "Invalid status");
      updates.status = body.status;
    }

    if (Object.keys(updates).length === 0) throw new ApiError(400, "Provide role or status");

    // An admin who demotes or deactivates themselves locks themselves out of
    // this page with no way back; another admin has to make that change.
    if (id === user.id) {
      if (updates.role !== undefined && updates.role !== "admin") {
        throw new ApiError(400, "You can't change your own admin role. Ask another admin.");
      }
      if (updates.status !== undefined && updates.status !== "active") {
        throw new ApiError(400, "You can't deactivate your own account. Ask another admin.");
      }
    }

    // Minors are never asked for or shown a real name. Moving an account to
    // teen or child drops any stored full name (metadata.real_name), merging so
    // the other metadata keys (study condition, onboarding, ...) are kept.
    if (updates.role !== undefined && !asksFullName(updates.role)) {
      const { data: existing } = await supabase
        .from("users")
        .select("metadata")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();
      const meta = (existing?.metadata || {}) as Record<string, unknown>;
      if (Object.prototype.hasOwnProperty.call(meta, "real_name")) {
        updates.metadata = Object.fromEntries(Object.entries(meta).filter(([key]) => key !== "real_name"));
      }
    }

    const { data, error } = await supabase
      .from("users")
      .update(updates)
      .eq("id", id)
      .is("deleted_at", null)
      .select("id, display_name, email, role, status, avatar_url, created_at")
      .maybeSingle();

    if (error) throw internalError("admin.users.update", error);
    if (!data) throw new ApiError(404, "User not found");
    return Response.json({ user: data });
  } catch (error) {
    return errorResponse(error);
  }
}
