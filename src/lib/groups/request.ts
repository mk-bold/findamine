/** What every group route does before anything else, and how it reads input. */

import type { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { assertCleanText } from "@/lib/moderation/guard";
import { ApiError, getAuthUser, type ApiAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { generalLimiter, groupInviteLimiter, socialLimiter } from "@/lib/utils/rate-limit";
import { assertCanUseGroups } from "./eligibility";
import { GROUP_NOT_FOUND_MESSAGE, inviteError } from "./errors";
import { groupsEnabled } from "./flag";
import { INVITE_DEFAULT_DAYS, INVITE_LIFETIMES_DAYS } from "./invite-rules";

type ServiceClient = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/** Also a check constraint in migration 105. */
export const GROUP_NAME_MAX = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** While groups are switched off, every route answers as if it did not exist. */
function assertGroupsEnabled(): void {
  if (!groupsEnabled()) throw new ApiError(404, "Not found");
}

/** The signed-in adult making this request, within the rate limit. */
export async function openGroupRequest(
  request: NextRequest,
  kind: "read" | "write"
): Promise<{ user: ApiAuthUser; supabase: ServiceClient }> {
  assertGroupsEnabled();
  if (kind === "write") assertTrustedOrigin(request);
  const user = await getAuthUser(request);
  if (!user) throw new ApiError(401, "Not authenticated");
  await (kind === "write" ? socialLimiter : generalLimiter).check(request, user.id);
  const supabase = await createSupabaseServiceClient();
  await assertCanUseGroups(supabase, user);
  return { user, supabase };
}

/**
 * Looking up an invite code: the one group request a signed-out visitor may
 * make. Limited per network before anything is looked up. Who is eligible is
 * part of the answer (migration 107), so nobody is turned away here.
 */
export async function openInviteLookup(
  request: NextRequest
): Promise<{ user: ApiAuthUser | null; supabase: ServiceClient }> {
  assertGroupsEnabled();
  await groupInviteLimiter.check(request);
  return { user: await getAuthUser(request), supabase: await createSupabaseServiceClient() };
}

export async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/** A group id from the path; a malformed one reads as an unknown group. */
export function parseGroupId(value: string): string {
  if (!UUID_RE.test(value)) throw new ApiError(404, GROUP_NOT_FOUND_MESSAGE);
  return value.toLowerCase();
}

export function parseInviteId(value: string): string {
  if (!UUID_RE.test(value)) throw inviteError("not_found");
  return value.toLowerCase();
}

/** How long a new link should last; the default when the caller doesn't say. */
export function parseInviteDays(value: unknown): number {
  if (value === undefined) return INVITE_DEFAULT_DAYS;
  if (typeof value !== "number" || !INVITE_LIFETIMES_DAYS.includes(value)) {
    throw new ApiError(400, "A link can last 1, 7 or 30 days.");
  }
  return value;
}

export function parseUserId(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new ApiError(400, "Choose a member of the group.");
  return value.toLowerCase();
}

/** Trimmed group name that passes the word filter, or an error the form can show. */
export function parseGroupName(value: unknown, role: string): string {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name) throw new ApiError(400, "Give your group a name.");
  // Counted in characters, as the database does, not UTF-16 units.
  if ([...name].length > GROUP_NAME_MAX) {
    throw new ApiError(400, `Group names can be at most ${GROUP_NAME_MAX} characters.`);
  }
  assertCleanText(name, { role, label: "That group name" });
  return name;
}
