import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser, requireRole } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { internalError } from "@/lib/utils/internal-error";
import {
  INVITE_DEFAULT_DAYS,
  INVITE_LABEL_MAX,
  INVITE_MAX_DAYS,
  INVITE_MAX_USES_LIMIT,
  generateInviteCode,
  hashInviteCode,
  invitePath,
  inviteStatus,
  normalizeInviteCode,
} from "@/lib/hunts/builder-invites";
import { writeAudit } from "../_lib/audit";

const ROUTE = "/api/v1/admin/hunt-invites";
const LIST_LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
const NO_STORE = { "Cache-Control": "private, no-store" };
/** Never includes code_hash. */
const COLUMNS = "id, label, max_uses, use_count, expires_at, created_at, revoked_at, creator:users!created_by(display_name)";

interface InviteRow {
  revoked_at: string | null;
  expires_at: string;
  use_count: number;
  max_uses: number;
}

const withStatus = (row: unknown) => ({ ...(row as InviteRow), status: inviteStatus(row as InviteRow) });

/** A whole number in range, the default when it was not sent, else 400. */
function wholeNumber(value: unknown, name: string, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw new ApiError(400, `${name} must be a whole number from 1 to ${max}.`);
  }
  return value;
}

function readLabel(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ApiError(400, "The label must be text.");
  const label = value.trim();
  if (label.length > INVITE_LABEL_MAX) {
    throw new ApiError(400, `Keep the label to ${INVITE_LABEL_MAX} characters or fewer.`);
  }
  return label || null;
}

/** GET /api/v1/admin/hunt-invites (admins only): the newest invites. Codes are never returned. */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    requireRole(user, "admin");

    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from("hunt_builder_invites")
      .select(COLUMNS)
      .order("created_at", { ascending: false })
      .limit(LIST_LIMIT);
    if (error) throw internalError(ROUTE, error, "Couldn't load the invites. Please try again.");

    return Response.json({ invites: (data ?? []).map(withStatus) }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * POST /api/v1/admin/hunt-invites (admins only)
 * Body: { label?, max_uses? (default 1), expires_in_days? (default 30) }
 * → 201 { invite, code, path }
 *
 * This response is the only time the code is ever shown: the database keeps a
 * hash of it.
 */
export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    requireRole(user, "admin");

    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const label = readLabel(body.label);
    const maxUses = wholeNumber(body.max_uses, "The number of uses", INVITE_MAX_USES_LIMIT, 1);
    const days = wholeNumber(body.expires_in_days, "The number of days", INVITE_MAX_DAYS, INVITE_DEFAULT_DAYS);

    const code = generateInviteCode();
    const supabase = await createSupabaseServiceClient();
    const { data, error } = await supabase
      .from("hunt_builder_invites")
      .insert({
        code_hash: hashInviteCode(normalizeInviteCode(code)!),
        label,
        max_uses: maxUses,
        use_count: 0,
        expires_at: new Date(Date.now() + days * DAY_MS).toISOString(),
        revoked_at: null,
        created_by: user.id,
      })
      .select(COLUMNS)
      .single();
    if (error || !data) throw internalError(ROUTE, error, "Couldn't create the invite. Please try again.");

    const invite = withStatus(data);
    await writeAudit(supabase, {
      user_id: user.id,
      action: "create",
      entity_type: "hunt_builder_invite",
      entity_id: (data as unknown as { id: string }).id,
      new_values: { op: "hunt_invite_create", label, max_uses: maxUses, expires_at: invite.expires_at },
    });

    return Response.json({ invite, code, path: invitePath(code) }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
