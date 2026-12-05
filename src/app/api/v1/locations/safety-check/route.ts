import { NextRequest } from "next/server";
import { getAuthUser, requireRole, errorResponse } from "@/lib/utils/api-auth";
import { parseCoordinates } from "../validation";
import { checkStopLocationOsm } from "@/lib/safety/osm-stop-check";
import { generalLimiter } from "@/lib/utils/rate-limit";

/**
 * POST /api/v1/locations/safety-check
 * Live OpenStreetMap pin check for creators in the stop editor.
 * Body: { latitude, longitude } -> { status, blocked, blocks, warnings }
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    requireRole(user, "teacher", "hunt_creator", "admin", "researcher");
    await generalLimiter.check(request, user.id);

    const body = await request.json().catch(() => ({}));
    const { lat, lng } = parseCoordinates(body.latitude, body.longitude);
    const result = await checkStopLocationOsm(lat, lng);
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
