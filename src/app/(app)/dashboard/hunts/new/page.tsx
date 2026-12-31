import NewHuntForm from "@/components/hunts/new-hunt-form";
import StartHunt from "@/components/hunts/workspace/start-hunt";
import CreatorAgreementGate from "@/components/hunts/creator-agreement";
import BuilderInvite from "@/components/hunts/builder-invite";
import { getViewerRow, type ViewerRow } from "@/lib/auth/viewer";
import { canUseAiHuntBuilder } from "@/lib/hunts/ai-builder-access";
import { BUILDER_INVITE_PARAM } from "@/lib/hunts/builder-rules";
import { getViewerBuilderAccess } from "@/lib/hunts/viewer-builder-access";
import { recentDrafts } from "@/lib/hunts/workspace/drafts";
import { huntWorkspaceEnabled } from "@/lib/hunts/workspace/flag";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { latestAcceptance } from "@/lib/legal/records";
import { needsCreatorAgreement } from "@/lib/legal/requirements";
import { logger } from "@/lib/utils/logger";

/**
 * Whether to show the one-time creator agreement (plan 7.1) before the form.
 * Called only for people with hunt building access; admins and researchers
 * are exempt. If the lookup fails, show it: accepting twice is harmless, and
 * POST /api/v1/hunts checks again either way.
 */
async function creatorAgreementRequired(viewer: ViewerRow | null): Promise<boolean> {
  if (!viewer || !needsCreatorAgreement(viewer.role, null)) return false;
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

/** Longest code worth putting in the form. */
const MAX_CODE_LENGTH = 64;

export default async function NewHuntPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Invite-only (migration 104). An invite link carries its code here.
  const { canBuild, reason } = await getViewerBuilderAccess();
  if (!canBuild && reason !== "staff" && reason !== "granted") {
    const code = (await searchParams)[BUILDER_INVITE_PARAM];
    return (
      <main className="mx-auto max-w-2xl px-4 py-6">
        <BuilderInvite reason={reason} initialCode={typeof code === "string" ? code.slice(0, MAX_CODE_LENGTH) : ""} />
      </main>
    );
  }

  // Shared with the (app) layout's lookup for this request: no extra query.
  const viewer = await getViewerRow();
  const agreementRequired = await creatorAgreementRequired(viewer);

  // The new builder's place-first start. The full form (presets, "Build with
  // AI") stays one link away.
  if (huntWorkspaceEnabled() && viewer && (await searchParams).form !== "full") {
    return (
      <CreatorAgreementGate required={agreementRequired}>
        <StartHunt drafts={await recentDrafts(await createSupabaseServiceClient(), viewer.id)} />
      </CreatorAgreementGate>
    );
  }

  // "Build with AI" is offered only to accounts the gate allows; POST
  // /api/v1/ai/recommend-hunt enforces the same rule.
  return (
    <CreatorAgreementGate required={agreementRequired}>
      <NewHuntForm canUseAi={canUseAiHuntBuilder(viewer)} />
    </CreatorAgreementGate>
  );
}
