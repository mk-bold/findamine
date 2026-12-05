import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { alertOverdueRemovalRequests } from "@/lib/safety/overdue-alerts";
import { cleanupExpiredPlayData } from "@/lib/safety/data-retention";

export const maxDuration = 60;

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

/**
 * Daily safety & COPPA maintenance cron:
 *   1. Alerts support when a property-owner removal request passes 2 business days.
 *   2. Scrubs arrival coordinates and uploaded stop photos older than 12 months.
 */
export async function GET(request: NextRequest) {
  const auth = request.headers.get("authorization");
  const secret = process.env.CRON_SECRET;
  if (!secret || !auth || !safeCompare(auth, `Bearer ${secret}`)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createSupabaseServiceClient();
  const [overdue, retention] = await Promise.all([
    alertOverdueRemovalRequests(supabase),
    cleanupExpiredPlayData(supabase),
  ]);

  return Response.json({ overdue, retention });
}
