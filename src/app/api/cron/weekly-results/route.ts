/**
 * Closes finished weeks for every group and awards the weekly winner badge
 * (issue #62, lib/social/weekly-results.ts).
 *
 * Runs every morning, 08:45 UTC: on Mondays that is one to three hours after
 * the week ends in Mountain Time, and on the other days it does nothing unless
 * Monday's run was missed. Vercel does not retry a failed cron, and may deliver
 * one twice; both are safe.
 *
 * CRON_SECRET auth, same pattern as the other crons.
 */

import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { groupsEnabled } from "@/lib/groups/flag";
import { weeklyBoardsEnabled } from "@/lib/social/weekly-flag";
import { closeFinishedWeeks } from "@/lib/social/weekly-results";

export const maxDuration = 60;

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

export async function GET(request: NextRequest) {
  const auth = request.headers.get("authorization");
  const secret = process.env.CRON_SECRET;
  if (!secret || !auth || !safeCompare(auth, `Bearer ${secret}`)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!weeklyBoardsEnabled() || !groupsEnabled()) return Response.json({ enabled: false, weeks: [] });

  try {
    const weeks = await closeFinishedWeeks(await createSupabaseServiceClient());
    return Response.json({ enabled: true, weeks });
  } catch (error) {
    console.error("weekly-results:", error instanceof Error ? error.message : String(error));
    return Response.json({ error: "Could not close the week" }, { status: 500 });
  }
}
