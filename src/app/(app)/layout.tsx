import TelemetryProvider from "@/components/telemetry/telemetry-provider";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getAuthId, getViewerRow } from "@/lib/auth/viewer";
import { showsMyHunts } from "@/lib/hunts/builder-rules";
import { getViewerBuilderAccess } from "@/lib/hunts/viewer-builder-access";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/lib/supabase/server";
import { totpEnabled } from "@/lib/auth/sign-in-settings";
import { safeNextPath } from "@/lib/services/auth-emails";
import TopBar from "@/components/layout/top-bar";
import AppChrome from "@/components/layout/app-chrome";
import Onboarding from "@/components/layout/onboarding";
import ConsentGate from "@/components/layout/consent-gate";
import PrivacyFirstChoiceGate from "@/components/layout/privacy-first-choice-gate";
import { AgeBandProvider } from "@/lib/themes/age-band-provider";
import { enrollParticipant } from "@/lib/services/enrollment";
import type { AgeBand } from "@/lib/themes/tokens";
import { bandForUser } from "@/lib/utils/age-band";
import { LOOK_COOKIE, isLooksEnabled, resolveLook } from "@/lib/themes/looks";
import { ClientFlagsProvider } from "@/lib/features/client-flags";
import { canUseHuntWorkspace } from "@/lib/hunts/workspace/flag";
import { HideInWorkspace } from "@/components/hunts/workspace/hide-in-workspace";
import { isJournalEnabled } from "@/lib/journal/entry";
import { canUseGroups } from "@/lib/groups/eligibility";
import { groupsEnabled } from "@/lib/groups/flag";
import { weeklyBoardsEnabled } from "@/lib/social/weekly-flag";
import { researchEligibility } from "@/lib/utils/research-eligibility";
import { applyNonParticipantDefaults } from "@/lib/services/non-participant-defaults";
import TermsUpdateGate from "@/components/legal/terms-update-gate";
import { termsGateApplies } from "@/lib/legal/requirements";
import { TERMS_REACCEPT_REQUIRED_VERSION } from "@/lib/constants/legal";
import { canShowAdsForUser, isUnder13OrChild } from "@/lib/ads/policy";
import SponsoredCard from "@/components/ads/sponsored-card";

/** Set by src/proxy.ts: the path + query being requested. */
const REQUEST_PATH_HEADER = "x-findamine-path";

/** The only part of this route group that signed-out visitors may see. */
function isPublicAppPath(path: string): boolean {
  return path === "/browse" || path.startsWith("/browse/") || path.startsWith("/browse?");
}

function loginUrl(path: string): string {
  const next = safeNextPath(path, "");
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // One auth check + one profile lookup per request: getViewerRow() is
  // React-cache()d, so pages that call it again reuse this result.
  const [viewer, requestHeaders] = await Promise.all([getViewerRow(), headers()]);
  const requestPath = requestHeaders.get(REQUEST_PATH_HEADER) ?? "";
  const isPublic = isPublicAppPath(requestPath);
  const authId = viewer ? viewer.auth_id : await getAuthId();

  // Backstop for the route guard in src/proxy.ts: nothing in this group except
  // the public catalogue renders for a signed-out visitor.
  if (!authId && !isPublic) {
    redirect(loginUrl(requestPath));
  }

  // App-layer TOTP check (when enabled): if the user has an authenticator app
  // enrolled (aal2 available) and hasn't entered their code yet (aal1), send
  // them to /login?mfa=1 before rendering app routes.
  if (authId && !isPublic && totpEnabled()) {
    const serverSupabase = await createSupabaseServerClient();
    const { data: aal } = await serverSupabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .catch(() => ({ data: null }));
    if (aal?.currentLevel === "aal1" && aal?.nextLevel === "aal2") {
      const safeNext = safeNextPath(requestPath, "");
      const mfaQuery = new URLSearchParams({ mfa: "1" });
      if (safeNext) mfaQuery.set("next", safeNext);
      redirect(`/login?${mfaQuery.toString()}`);
    }
  }

  let profile = null;
  let ageBand: AgeBand = "intermediate";
  let privacyFriction: "low" | "high" | null = null;
  // Adults only (owner decision 2026-10-15): one shared rule decides who sees
  // the consent gate, may consent, and may be randomized.
  let researchEligible = false;
  let needsDateOfBirth = false;

  if (authId) {
    const data = viewer;
    // DOB and the visibility map stay on the server: only the fields the
    // navbar needs are passed on to client components.
    const storedVisibility = data?.profile_visibility;
    profile = data
      ? {
          id: data.id,
          display_name: data.display_name,
          role: data.role,
          avatar_url: data.avatar_url,
          metadata: data.metadata,
        }
      : null;
    // Invitable adults see the consent gate; those with no date of birth on
    // file (parent / teacher / hunt_creator) are asked for it there before
    // they can join. Enrollment itself requires an 18+ DOB.
    const eligibility = data
      ? researchEligibility({ role: data.role, date_of_birth: data.date_of_birth })
      : null;
    researchEligible = eligibility?.eligible ?? false;
    needsDateOfBirth = eligibility?.eligible === true && eligibility.ageBasis === "needs_date_of_birth";

    // A session without a (live) profile row cannot use the app. /login tells
    // the person what happened instead of rendering empty pages.
    if (!profile && !isPublic) {
      redirect(loginUrl(requestPath));
    }

    // Auto-enroll into the active study (idempotent; never throws). This is the
    // canonical enrollment trigger — runs once the user is real and authenticated.
    // Ineligible users are never randomized (enrollment re-checks this too).
    if (profile && researchEligible) {
      const enrollment = await enrollParticipant(profile.id);
      const meta = (profile.metadata || {}) as Record<string, unknown>;
      const assigned = enrollment.frictionCondition ?? meta.privacy_friction;
      privacyFriction = assigned === "low" || assigned === "high" ? assigned : null;
    }

    // The stored age band came with the profile lookup, and birth date
    // advances the skin automatically at 13 (Pulse) and 18 (Field Guide).
    if (profile) {
      ageBand = bandForUser(data?.effective_band, profile.role, data?.date_of_birth);

      // Anyone outside the study starts private-leaning instead of with an
      // empty map (which is enforced as "everyone"). Skips enrolled users.
      // Pure side-effect write (nothing rendered depends on it), and it runs
      // after enrollment above so it still sees a fresh enrollment row. It is
      // a no-op for anyone who already has a map, so it only costs a request
      // the first time.
      const userId = profile.id;
      const visibility = storedVisibility as Record<string, unknown> | null | undefined;
      if (!visibility || Object.keys(visibility).length === 0) {
        after(() => applyNonParticipantDefaults(userId, ageBand, visibility));
      }
    }
  }

  // My Hunts and the welcome tour follow hunt building access, not the role.
  const builderAccess = await getViewerBuilderAccess();
  const myHunts = showsMyHunts(builderAccess);

  // The look is paint only and is remembered per device. A signed-out visitor
  // to the public catalogue gets the adult look unless they picked another.
  const look = isLooksEnabled()
    ? resolveLook((await cookies()).get(LOOK_COOKIE)?.value, profile ? ageBand : "adult")
    : null;

  const hasGroups = groupsEnabled() && viewer !== null && canUseGroups(viewer);

  // Strict COPPA + paid-tier ad gate: under-13 children and signed-out
  // visitors get zero ads and zero extra billing queries.
  let adsEligible = false;
  if (profile && !isUnder13OrChild({ role: profile.role, ageBand, dateOfBirth: viewer?.date_of_birth })) {
    const db = await createSupabaseServiceClient();
    const [{ data: sub }, { data: pass }] = await Promise.all([
      db
        .from("user_subscriptions")
        .select("plan_key, status")
        .eq("user_id", profile.id)
        .maybeSingle(),
      db
        .from("hunt_event_passes")
        .select("id")
        .eq("user_id", profile.id)
        .eq("status", "active")
        .limit(1)
        .maybeSingle(),
    ]);
    adsEligible = canShowAdsForUser({
      userId: profile.id,
      role: profile.role,
      ageBand,
      dateOfBirth: viewer?.date_of_birth,
      subscriptionPlanKey: sub?.plan_key,
      subscriptionStatus: sub?.status,
      hasActiveEventPass: Boolean(pass),
    });
  }

  return (
    <AgeBandProvider initialBand={ageBand} initialLook={look}>
      {/* Top bar: logo/greeting, survey nudge and bell. Privacy settings
          live in the Profile tab (showPrivacyProfileRow). */}
      <TopBar user={profile ? { ...profile, privacy_friction: privacyFriction, shows_my_hunts: myHunts } : null} />
      {profile && <Onboarding role={profile.role} canBuildHunts={builderAccess.canBuild} showsMyHunts={myHunts} />}
      {/* Screen views, app foreground/background and client errors. Study
          data: only research-eligible adults; the server also drops events
          from anyone who is not an active, consented participant. */}
      {profile && researchEligible && <TelemetryProvider />}
      {/* Research-consent gate: adults only. Children, teens, under-18s by date
          of birth, and staff never see it (researchEligibility). */}
      {profile && researchEligible && <ConsentGate needsDateOfBirth={needsDateOfBirth} />}
      {/* Neutral-default participants must make an explicit first privacy choice. */}
      {profile && researchEligible && <PrivacyFirstChoiceGate />}
      {/* Re-acceptance of changed terms (D3). Not mounted at all while no
          re-acceptance is required, and never for children. */}
      {profile && termsGateApplies(profile.role, TERMS_REACCEPT_REQUIRED_VERSION) && (
        <TermsUpdateGate role={profile.role} />
      )}
      {/* Tab bar, active-hunt mini-bar, and the bottom padding they need. */}
      {/* Release flags for entry points only; each feature checks its own flag. */}
      <ClientFlagsProvider
        flags={{
          journal: isJournalEnabled(),
          groups: hasGroups,
          weeklyBoards: hasGroups && weeklyBoardsEnabled(),
          huntWorkspace: canUseHuntWorkspace(viewer),
        }}
      >
        <AppChrome user={profile ? { role: profile.role, shows_my_hunts: myHunts } : null}>
          {children}
          {adsEligible && profile && (
            <HideInWorkspace>
              <SponsoredCard eligible={adsEligible} seed={profile.id} />
            </HideInWorkspace>
          )}
        </AppChrome>
      </ClientFlagsProvider>
    </AgeBandProvider>
  );
}
