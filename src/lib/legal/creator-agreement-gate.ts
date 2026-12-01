/**
 * Server check for the one-time creator agreement (plan 7.1). Every route
 * that makes a new hunt for a person calls it: POST /api/v1/hunts and
 * POST /api/v1/hunts/[id]/clone. Admins and researchers are exempt. A failed
 * lookup throws, so no hunt is created without the check.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { latestAcceptance } from "@/lib/legal/records";
import { CREATOR_AGREEMENT_VERSION } from "@/lib/constants/legal";
import {
  NEEDS_CREATOR_AGREEMENT_CODE,
  isCreatorAgreementExempt,
  needsCreatorAgreement,
} from "@/lib/legal/requirements";

export const CREATOR_AGREEMENT_MESSAGE =
  "Please read and accept the creator agreement first. It appears on the New hunt page. If you're already on that page, reload it.";

/** A 409 response when the person still owes the agreement, else null. */
export async function creatorAgreementBlock(
  supabase: SupabaseClient,
  user: { id: string; role: string | null | undefined }
): Promise<Response | null> {
  if (isCreatorAgreementExempt(user.role)) return null;
  const latest = await latestAcceptance(supabase, user.id, "creator_agreement");
  if (!needsCreatorAgreement(user.role, latest?.version)) return null;
  return Response.json(
    {
      error: CREATOR_AGREEMENT_MESSAGE,
      code: NEEDS_CREATOR_AGREEMENT_CODE,
      version: CREATOR_AGREEMENT_VERSION,
    },
    { status: 409 }
  );
}
