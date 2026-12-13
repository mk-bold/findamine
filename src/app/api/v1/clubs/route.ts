import { NextRequest } from "next/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { canJoinClub, clubsEnabled, CLUB_SCOPES, type ClubScope } from "@/lib/social/clubs";

/**
 * Persistent clubs status & eligibility check (off by default).
 * Returns `{ enabled: false }` until `FINDAMINE_CLUBS_ENABLED=1` and the
 * clubs tables are provisioned.
 */
export async function GET(request: NextRequest) {
  try {
    if (!clubsEnabled()) {
      return Response.json({ enabled: false });
    }
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const eligibleScopes = CLUB_SCOPES.filter(
      (scope) =>
        canJoinClub({
          userRole: user.role,
          clubScope: scope,
          inOrganizersRoster: true,
          isFamilyMember: true,
        }).allowed
    );

    return Response.json({
      enabled: true,
      role: user.role,
      eligible_scopes: eligibleScopes,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!clubsEnabled()) throw new ApiError(404, "Not found");
    assertTrustedOrigin(request);

    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const body = (await request.json().catch(() => null)) as { scope?: unknown } | null;
    const scope = typeof body?.scope === "string" ? (body.scope as ClubScope) : null;
    if (!scope || !(CLUB_SCOPES as readonly string[]).includes(scope)) {
      throw new ApiError(400, "Valid club scope is required.");
    }

    const check = canJoinClub({ userRole: user.role, clubScope: scope });
    if (!check.allowed) throw new ApiError(403, check.reason);

    return Response.json({ ok: true, scope }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
