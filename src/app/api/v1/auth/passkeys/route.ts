import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from("user_passkeys")
      .select("id, friendly_name, device_type, backed_up, created_at, last_used_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) throw new ApiError(500, "Couldn't load passkeys.");
    return Response.json({ passkeys: data || [] });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    if (!body || typeof body.id !== "string" || !body.id) {
      throw new ApiError(400, "Passkey id is required.");
    }

    const supabase = await createSupabaseServiceClient();
    const { error } = await supabase
      .from("user_passkeys")
      .delete()
      .eq("id", body.id)
      .eq("user_id", user.id);

    if (error) throw new ApiError(500, "Couldn't remove that passkey.");
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
