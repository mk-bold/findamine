import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { withdrawFromStudy } from "@/lib/services/study-withdrawal";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";

/** Leave the research study (see withdrawFromStudy). Findamine itself keeps working. */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();
    return Response.json({ ok: true, ...(await withdrawFromStudy(supabase, user.id)) });
  } catch (error) {
    return errorResponse(error);
  }
}
