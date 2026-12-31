import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getHuntBuilderAccess, requireHuntBuilder } from "@/lib/hunts/builder-access";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import { canAccessHunt } from "@/lib/hunts/review";
import {
  LEARNING_RULES_KEY,
  learningRulesEnabled,
  parseLearningRules,
  readLearningRules,
} from "@/lib/hunts/learning-rules";

const ROUTE = "/api/v1/hunts/[id]/learning-rules";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!learningRulesEnabled()) {
      return Response.json({ enabled: false });
    }
    const { id: huntId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();
    const { data: hunt, error } = await supabase
      .from("hunts")
      .select("id, created_by, status, review_status, metadata")
      .eq("id", huntId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) throw internalError(ROUTE, error);
    if (!hunt) throw new ApiError(404, "Hunt not found");

    const allowed = await canAccessHunt(
      supabase,
      { created_by: hunt.created_by ?? "", status: hunt.status, review_status: hunt.review_status ?? null },
      user
    );
    if (!allowed) throw new ApiError(404, "Hunt not found");

    return Response.json({
      enabled: true,
      rules: readLearningRules((hunt.metadata as Record<string, unknown> | null) ?? null),
      can_edit:
        (hunt.created_by === user.id || user.role === "admin") && (await getHuntBuilderAccess(user)).canBuild,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!learningRulesEnabled()) throw new ApiError(404, "Not found");
    assertTrustedOrigin(request);

    const { id: huntId } = await params;
    const user = await requireHuntBuilder(await getAuthUser(request));

    const body = await request.json().catch(() => null);
    const parsed = parseLearningRules(body);
    if (!parsed.ok) throw new ApiError(400, parsed.error);

    const supabase = await createSupabaseServiceClient();
    const { data: hunt, error } = await supabase
      .from("hunts")
      .select("id, created_by, metadata")
      .eq("id", huntId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) throw internalError(ROUTE, error);
    if (!hunt) throw new ApiError(404, "Hunt not found");

    if (hunt.created_by !== user.id && user.role !== "admin") {
      throw new ApiError(403, "Only the hunt organizer or an admin can change learning rules.");
    }

    const existingMeta =
      hunt.metadata && typeof hunt.metadata === "object" && !Array.isArray(hunt.metadata)
        ? (hunt.metadata as Record<string, unknown>)
        : {};

    const { error: updErr } = await supabase
      .from("hunts")
      .update({
        metadata: {
          ...existingMeta,
          [LEARNING_RULES_KEY]: parsed.rules,
        },
      })
      .eq("id", huntId);

    if (updErr) throw internalError(ROUTE, updErr);

    return Response.json({ rules: parsed.rules });
  } catch (error) {
    return errorResponse(error);
  }
}
