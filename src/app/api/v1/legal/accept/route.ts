import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getHuntBuilderAccess, requireHuntBuilder } from "@/lib/hunts/builder-access";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { generalLimiter } from "@/lib/utils/rate-limit";
import { logger } from "@/lib/utils/logger";
import { isAppUserAgent } from "@/lib/native/user-agent";
import {
  latestAcceptance,
  recordLegalAcceptances,
  type LegalAcceptanceInput,
} from "@/lib/legal/records";
import {
  CREATOR_AGREEMENT_VERSION,
  PRIVACY_VERSION,
  TERMS_CHANGE_SUMMARY,
  TERMS_REACCEPT_REQUIRED_VERSION,
  TERMS_VERSION,
} from "@/lib/constants/legal";
import { latestAgeSignal, minorBindingMetadata, termsBindingForAccount } from "@/lib/legal/age-assurance";
import {
  ACCEPTABLE_DOCUMENTS,
  isAcceptableDocument,
  needsCreatorAgreement,
  needsTermsReaccept,
  termsGateApplies,
} from "@/lib/legal/requirements";

/**
 * Agreements a signed-in person gives after sign-up.
 *
 * GET  what this person still has to accept: the terms again (decision D3,
 *      only while TERMS_REACCEPT_REQUIRED_VERSION is set) and, for hunt
 *      creators, the one-time creator agreement (plan 7.1).
 * POST { document: "terms" | "creator_agreement", accepted: true } records the
 *      agreement at today's version. "terms" records the Terms of Use and the
 *      Privacy Policy together (method "reaccept"). "creator_agreement" records
 *      the creator agreement (method "creator_first_hunt"); only people with
 *      hunt building access may give it. Children cannot accept terms here: the parent
 *      or teacher who created the account accepted for them.
 *
 * The server writes every record (service role); nothing a client sends
 * decides the version.
 */

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();

    const required = TERMS_REACCEPT_REQUIRED_VERSION;
    const termsLatest = termsGateApplies(user.role, required)
      ? await latestAcceptance(supabase, user.id, "terms")
      : null;
    const { canBuild } = await getHuntBuilderAccess(user);
    const creatorLatest = canBuild
      ? await latestAcceptance(supabase, user.id, "creator_agreement")
      : null;

    return Response.json({
      terms: {
        current_version: TERMS_VERSION,
        required_version: required,
        accepted_version: termsLatest?.version ?? null,
        reaccept_required: needsTermsReaccept({
          role: user.role,
          requiredVersion: required,
          latestTermsVersion: termsLatest?.version,
        }),
        change_summary: TERMS_CHANGE_SUMMARY,
      },
      creator_agreement: {
        version: CREATOR_AGREEMENT_VERSION,
        accepted_version: creatorLatest?.version ?? null,
        required: canBuild && needsCreatorAgreement(user.role, creatorLatest?.version),
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    await generalLimiter.check(request, user.id);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const document = body?.document;
    if (!isAcceptableDocument(document)) {
      throw new ApiError(400, `document must be one of: ${ACCEPTABLE_DOCUMENTS.join(", ")}`);
    }
    if (body?.accepted !== true) {
      throw new ApiError(400, "Please tick the box to agree before you continue.");
    }

    const supabase = await createSupabaseServiceClient();
    const platform = isAppUserAgent(request.headers.get("user-agent")) ? "app" : "web";
    let rows: LegalAcceptanceInput[];

    if (document === "terms") {
      if (user.role === "child") {
        throw new ApiError(403, "A parent or teacher accepts the terms for a child account.");
      }
      // D21: a teen's record says whether the agreement can bind under the
      // app-store law, from the latest server-written store age signal.
      const binding = termsBindingForAccount(
        user.role,
        user.role === "teen" ? await latestAgeSignal(supabase, user.id) : null
      );
      const metadata = { role: user.role, platform, ...minorBindingMetadata(binding) };
      rows = [
        { userId: user.id, document: "terms", version: TERMS_VERSION, method: "reaccept", metadata },
        { userId: user.id, document: "privacy", version: PRIVACY_VERSION, method: "reaccept", metadata },
      ];
    } else {
      await requireHuntBuilder(user);
      rows = [
        {
          userId: user.id,
          document: "creator_agreement",
          version: CREATOR_AGREEMENT_VERSION,
          method: "creator_first_hunt",
          metadata: { role: user.role, platform },
        },
      ];
    }

    try {
      await recordLegalAcceptances(supabase, rows);
    } catch (err) {
      logger.error("legal.acceptance_record_failed", {
        flow: document === "terms" ? "reaccept" : "creator_agreement",
        userId: user.id,
        error: err instanceof Error ? err.message : String(err),
      });
      throw new ApiError(500, "We couldn't save your agreement. Please try again.");
    }

    return Response.json(
      { accepted: rows.map((row) => ({ document: row.document, version: row.version })) },
      { status: 201 }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
