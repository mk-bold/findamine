import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { playLimiter } from "@/lib/utils/rate-limit";
import { internalError } from "@/lib/utils/internal-error";
import { MAX_SAFETY_EVENTS, SAFETY_EVENT_TYPES, isSafetyEventType } from "@/lib/play/safety";

const ROUTE = "/api/v1/play/[huntId]/safety-event";

/**
 * POST /api/v1/play/[huntId]/safety-event  { type } → { ok: true, event }
 *
 * Records a safety tap during play (plan 8.6) in the caller's own active
 * session: `play_sessions.metadata.safety_events`, a list of { type, at }
 * with the server's time, capped at the newest MAX_SAFETY_EVENTS. `type` must
 * be one of SAFETY_EVENT_TYPES ("speed_passenger": the player said they are a
 * passenger; "speed_pause": they paused instead). Nothing else is stored: no
 * speed, location or device id.
 *
 * 400 for an unknown type, 401 signed out, 404 when the caller has no active
 * session on this hunt.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ huntId: string }> }
) {
  try {
    const { huntId } = await params;
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    await playLimiter.check(request, user.id);

    const body = (await request.json().catch(() => null)) as { type?: unknown } | null;
    const type = body && typeof body === "object" ? body.type : undefined;
    if (!isSafetyEventType(type)) {
      throw new ApiError(400, `type must be one of: ${SAFETY_EVENT_TYPES.join(", ")}`);
    }

    const supabase = await createSupabaseServiceClient();

    // Only the caller's own active session: the lookup is by their user id.
    const { data: session, error } = await supabase
      .from("play_sessions")
      .select("id, metadata")
      .eq("hunt_id", huntId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    if (error) throw internalError(ROUTE, error);
    if (!session) throw new ApiError(404, "No active play session");

    const metadata = (session.metadata && typeof session.metadata === "object" ? session.metadata : {}) as Record<
      string,
      unknown
    >;
    const previous = Array.isArray(metadata.safety_events) ? metadata.safety_events : [];
    const event = { type, at: new Date().toISOString() };
    const safetyEvents = [...previous, event].slice(-MAX_SAFETY_EVENTS);

    // Read, append, write: the newest metadata is spread so other keys stay.
    const { error: updateError } = await supabase
      .from("play_sessions")
      .update({ metadata: { ...metadata, safety_events: safetyEvents } })
      .eq("id", session.id)
      .eq("user_id", user.id);
    if (updateError) throw internalError(ROUTE, updateError);

    return Response.json({ ok: true, event });
  } catch (error) {
    return errorResponse(error);
  }
}
