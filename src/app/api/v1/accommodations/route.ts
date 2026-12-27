import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, requireRole, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { isRosterStudentOf } from "@/lib/hunts/review";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

async function assertCanManageAccommodations(
  supabase: ServiceClient,
  actor: { id: string; role: string },
  targetUserId: string
): Promise<void> {
  if (actor.role === "admin") return;
  if (actor.role === "parent") {
    const { data: child } = await supabase
      .from("users")
      .select("id")
      .eq("id", targetUserId)
      .eq("parent_id", actor.id)
      .maybeSingle();
    if (!child) {
      throw new ApiError(403, "Cannot manage accommodations for a user who is not your child");
    }
    return;
  }
  if (actor.role === "teacher") {
    const allowed = targetUserId === actor.id || (await isRosterStudentOf(supabase, actor.id, targetUserId));
    if (!allowed) {
      throw new ApiError(403, "Cannot manage accommodations for a user not on your roster");
    }
    return;
  }
  throw new ApiError(403, "Forbidden");
}

async function teacherOverseesStudent(
  supabase: Awaited<ReturnType<typeof createSupabaseServiceClient>>,
  teacherId: string,
  studentId: string
): Promise<boolean> {
  const { data: rosters } = await supabase
    .from("rosters")
    .select("id")
    .eq("teacher_id", teacherId);
  const rosterIds = (rosters || []).map((r) => r.id as string);
  if (rosterIds.length === 0) return false;
  const { data: member } = await supabase
    .from("roster_members")
    .select("id")
    .in("roster_id", rosterIds)
    .eq("user_id", studentId)
    .maybeSingle();
  return Boolean(member);
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const { searchParams } = new URL(request.url);
    const userId = searchParams.get("user_id") || user.id;
    const supabase = await createSupabaseServiceClient();

    if (userId !== user.id && !["admin", "researcher"].includes(user.role)) {
      if (user.role === "parent") {
        const { data: child } = await supabase
          .from("users")
          .select("id")
          .eq("id", userId)
          .eq("parent_id", user.id)
          .maybeSingle();
        if (!child) {
          throw new ApiError(403, "Cannot view accommodations for a user who is not your child");
        }
      } else if (user.role === "teacher") {
        if (!(await teacherOverseesStudent(supabase, user.id, userId))) {
          throw new ApiError(403, "Cannot view accommodations for a student outside your rosters");
        }
      } else {
        throw new ApiError(403, "Cannot view other users' accommodations");
      }
    }

    const { data } = await supabase
      .from("accommodations")
      .select("id, user_id, accommodation_type, settings, active, created_by, created_at")
      .eq("user_id", userId)
      .eq("active", true)
      .limit(50);

    return Response.json({ accommodations: data || [] });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    requireRole(user, "teacher", "parent", "admin");

    const body = await request.json();
    if (typeof body.user_id !== "string" || !body.user_id) {
      throw new ApiError(400, "user_id required");
    }

    const supabase = await createSupabaseServiceClient();
    await assertCanManageAccommodations(supabase, user, body.user_id);

    const { data, error } = await supabase
      .from("accommodations")
      .insert({
        user_id: body.user_id,
        accommodation_type: body.accommodation_type,
        settings: body.settings || {},
        created_by: user.id,
      })
      .select()
      .single();

    if (error) throw internalError("accommodations.post", error);
    return Response.json({ accommodation: data }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    requireRole(user, "teacher", "parent", "admin");

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) throw new ApiError(400, "id required");

    const supabase = await createSupabaseServiceClient();
    const { data: existing, error: fetchError } = await supabase
      .from("accommodations")
      .select("id, user_id, created_by")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) throw internalError("accommodations.delete.lookup", fetchError);
    if (!existing) throw new ApiError(404, "Accommodation not found");

    if (existing.created_by !== user.id) {
      await assertCanManageAccommodations(supabase, user, existing.user_id);
    }

    const { error } = await supabase
      .from("accommodations")
      .update({ active: false })
      .eq("id", id);

    if (error) throw internalError("accommodations.delete", error);
    return Response.json({ message: "Accommodation deactivated" });
  } catch (error) {
    return errorResponse(error);
  }
}
