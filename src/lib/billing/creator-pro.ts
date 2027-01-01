import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { logger } from "@/lib/utils/logger";

/**
 * Who has Creator Pro. The plan is read on every call, so an ended
 * subscription stops counting straight away. Server only; the page uses it to
 * decide what to show and the route uses it to decide what is allowed.
 */

const PLANS: readonly string[] = ["creator_pro_monthly", "creator_pro_yearly", "school_district_yearly"];
const PAID_UP: readonly string[] = ["active", "trialing"];
/** Staff have it so they can run and support it. */
const STAFF: readonly string[] = ["admin", "researcher"];

export const isCreatorProPlan = (planKey: string | null | undefined, status: string | null | undefined): boolean =>
  PLANS.includes(planKey ?? "") && PAID_UP.includes(status ?? "");

/** Throws 503 when the plan can't be read. */
export async function hasCreatorPro(user: { id: string; role: string }): Promise<boolean> {
  if (STAFF.includes(user.role)) return true;
  const db = await createSupabaseServiceClient();
  const { data, error } = await db.from("user_subscriptions").select("plan_key, status").eq("user_id", user.id).maybeSingle();
  if (error) {
    logger.error("billing.creator_pro_lookup_failed", { userId: user.id, error: error.message });
    throw new ApiError(503, "We couldn't check your plan. Please try again in a moment.");
  }
  return isCreatorProPlan(data?.plan_key, data?.status);
}
