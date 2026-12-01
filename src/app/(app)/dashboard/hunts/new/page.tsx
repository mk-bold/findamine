import NewHuntForm from "@/components/hunts/new-hunt-form";
import CreatorAgreementGate from "@/components/hunts/creator-agreement";
import { getViewerRow, type ViewerRow } from "@/lib/auth/viewer";
import { canUseAiHuntBuilder } from "@/lib/hunts/ai-builder-access";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { latestAcceptance } from "@/lib/legal/records";
import { canCreateHunts, needsCreatorAgreement } from "@/lib/legal/requirements";
import { logger } from "@/lib/utils/logger";

/**
 * Whether to show the one-time creator agreement (plan 7.1) before the form.
 * Only for roles that can create hunts and are not exempt (admins and
 * researchers). If the lookup fails, show it: accepting twice is harmless, and
 * POST /api/v1/hunts checks again either way.
 */
async function creatorAgreementRequired(viewer: ViewerRow | null): Promise<boolean> {
  if (!viewer || !canCreateHunts(viewer.role)) return false;
  if (!needsCreatorAgreement(viewer.role, null)) return false;
  try {
    const db = await createSupabaseServiceClient();
    const latest = await latestAcceptance(db, viewer.id, "creator_agreement");
    return needsCreatorAgreement(viewer.role, latest?.version);
  } catch (err) {
    logger.error("legal.creator_agreement_lookup_failed", {
      userId: viewer.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return true;
  }
}

export default async function NewHuntPage() {
  // Shared with the (app) layout's lookup for this request: no extra query.
  const viewer = await getViewerRow();
  const agreementRequired = await creatorAgreementRequired(viewer);

  // "Build with AI" is offered only to accounts the gate allows; POST
  // /api/v1/ai/recommend-hunt enforces the same rule.
  return (
    <CreatorAgreementGate required={agreementRequired}>
      <NewHuntForm canUseAi={canUseAiHuntBuilder(viewer)} />
    </CreatorAgreementGate>
  );
}
