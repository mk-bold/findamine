import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthUser, requireRole, errorResponse, ApiError } from "@/lib/utils/api-auth";
import { MODERATOR_ROLES } from "@/lib/moderation/roles";
import { internalError } from "@/lib/utils/internal-error";
import {
  APP_FEEDBACK_TABLE,
  FEEDBACK_KINDS,
  FEEDBACK_STATUSES,
  isFeedbackKind,
  isFeedbackStatus,
  isMissingTableError,
} from "@/lib/feedback/app-feedback";

const ROUTE = "/api/v1/admin/app-feedback";
const PAGE_SIZE = 100;

/**
 * GET /api/v1/admin/app-feedback?type=&status= (admins only): newest first,
 * up to 100. type is one of FEEDBACK_KINDS, status one of new / seen / fixed;
 * leave either out for all.
 * → { items, table_ready }. Each item carries contact_email only when the
 * sender ticked "You can contact me".
 *
 * Until migration 095 is applied, answers { items: [], table_ready: false }
 * so the page can say so instead of failing.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    requireRole(user, ...MODERATOR_ROLES);

    const params = request.nextUrl.searchParams;
    const type = params.get("type") || null;
    const status = params.get("status") || null;
    if (type && !isFeedbackKind(type)) throw new ApiError(400, `Invalid type. Valid: ${FEEDBACK_KINDS.join(", ")}`);
    if (status && !isFeedbackStatus(status)) {
      throw new ApiError(400, `Invalid status. Valid: ${FEEDBACK_STATUSES.join(", ")}`);
    }

    const supabase = await createSupabaseServiceClient();
    const columns = "id, kind, message, rating, hunt_id, user_id, contact_ok, context, status, admin_note, reviewed_at, created_at";
    const load = (withSafety: boolean) => {
      let query = supabase.from(APP_FEEDBACK_TABLE)
        .select(withSafety ? `${columns}, is_safety` : columns)
        .order("created_at", { ascending: false }).limit(PAGE_SIZE);
      if (type) query = query.eq("kind", type);
      if (status) query = query.eq("status", status);
      return query;
    };
    let { data, error } = await load(true);
    if (error?.code === "42703") ({ data, error } = await load(false));
    if (error) {
      if (isMissingTableError(error)) return Response.json({ items: [], table_ready: false });
      throw internalError(ROUTE, error, "Couldn't load feedback.");
    }
    const items = (data ?? []) as unknown as { user_id: string | null; contact_ok: boolean; is_safety?: boolean; context?: { is_safety?: boolean } | null }[];

    // An address only for people who ticked "You can contact me".
    const contactIds = [...new Set(items.filter((i) => i.contact_ok && i.user_id).map((i) => i.user_id as string))];
    const emails = new Map<string, string>();
    if (contactIds.length > 0) {
      const { data: users } = await supabase.from("users").select("id, email").in("id", contactIds);
      for (const u of (users ?? []) as { id: string; email: string | null }[]) {
        if (u.email) emails.set(u.id, u.email);
      }
    }

    return Response.json({
      items: items.map((i) => ({
        ...i,
        is_safety: i.is_safety === true || i.context?.is_safety === true,
        contact_email: i.contact_ok && i.user_id ? emails.get(i.user_id) ?? null : null,
      })),
      table_ready: true,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
