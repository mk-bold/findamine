import { NextRequest } from "next/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { canSubmitToGallery, galleryEnabled, nextGalleryStatus, type GalleryStatus } from "@/lib/social/gallery";

/**
 * Moderated gallery submission & review policy endpoint (off by default).
 * Every submission starts as `pending_review` for human moderation.
 */
export async function POST(request: NextRequest) {
  try {
    if (!galleryEnabled()) throw new ApiError(404, "Not found");
    assertTrustedOrigin(request);

    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const submitCheck = canSubmitToGallery(user.role);
    if (!submitCheck.allowed) throw new ApiError(403, submitCheck.reason);

    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
      current_status?: unknown;
      is_submitter?: unknown;
    } | null;

    if (body?.action === "approve" || body?.action === "reject" || body?.action === "appeal") {
      const current =
        typeof body.current_status === "string" ? (body.current_status as GalleryStatus) : "pending_review";
      const transition = nextGalleryStatus(
        current,
        body.action,
        user.role,
        body.is_submitter === true
      );
      if (!transition.ok) throw new ApiError(transition.status, transition.error);
      return Response.json({ status: transition.status });
    }

    return Response.json({ status: "pending_review" }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
