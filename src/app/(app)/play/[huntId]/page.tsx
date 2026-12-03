"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { PrivacyNoticeToast } from "@/components/play/privacy-notice-toast";
import { HuntSafetyBriefing } from "@/components/play/hunt-safety-briefing";
import { SpeedGuard } from "@/components/play/speed-guard";
import { SunsetBanner } from "@/components/play/sunset-banner";
import { SurveyReadyPrompt } from "@/components/study/survey-ready-prompt";
import { CodenameForm, PlayEmpty, PlayLoadError, PlayLoading, PlayNeedsFirstHunt } from "@/components/play/play-states";
import { HuntSummary } from "@/components/play/hunt-summary";
import { PlayScreen } from "@/components/play/play-screen";
import { useCelebrationState } from "@/lib/play/use-celebration-state";
import { usePlaySession } from "@/lib/play/use-play-session";
import { useStopFlow } from "@/lib/play/use-stop-flow";
import { goBack } from "@/lib/navigation/in-app-history";
import type { Find } from "@/lib/play/play-types";

// Confetti + framer-motion presence only matter once a stop is solved, so they
// load as their own chunk the first time a celebration is requested.
const Celebration = dynamic(() => import("@/components/ui/celebration").then((mod) => mod.Celebration), {
  ssr: false,
});

/**
 * Where the sunset banner computes sunset: the first stop whose coordinates
 * the device already has, else the hunt's map center. Nothing is fetched for it.
 */
function sunsetPoint(finds: Find[], center: { lat: number; lng: number } | null): { lat: number; lng: number } | null {
  for (const find of finds) {
    const lat = find.locations?.latitude;
    const lng = find.locations?.longitude;
    if (typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)) {
      return { lat, lng };
    }
  }
  return center;
}

export default function PlayPage() {
  const router = useRouter();
  const { huntId } = useParams();
  const huntIdString = typeof huntId === "string" ? huntId : undefined;
  const celebration = useCelebrationState();
  const session = usePlaySession(huntId, celebration);
  const flow = useStopFlow(huntId, session, celebration);
  const [codenameInput, setCodenameInput] = useState("");
  // Stay mounted after the first celebration so it can animate out.
  const [celebrationRequested, setCelebrationRequested] = useState(false);
  if (celebration.show && !celebrationRequested) setCelebrationRequested(true);

  // The safety briefing before the first clue (plan 8.2). The start route
  // decides when it shows; it stays up, busy, while the tap's request runs.
  if (session.safetyBriefing) {
    return (
      <HuntSafetyBriefing
        facts={session.safetyBriefing.facts}
        busy={session.loading}
        onAgree={() => session.acceptSafetyBriefing()}
        onNotNow={() =>
          goBack({ fallbackHref: huntIdString ? `/browse/${huntIdString}` : "/browse", replace: (href) => router.replace(href) })
        }
      />
    );
  }

  if (session.loading) return <PlayLoading />;

  if (session.needsCodename) {
    return (
      <CodenameForm
        value={codenameInput}
        onChange={setCodenameInput}
        error={session.codenameError}
        onStart={(options) => session.loadHunt(options)}
      />
    );
  }

  if (session.needsFirstHunt) return <PlayNeedsFirstHunt message={session.needsFirstHunt} />;

  if (session.loadError) {
    return <PlayLoadError message={session.loadError} onRetry={() => session.loadHunt()} />;
  }

  if (session.finds.length === 0 && !session.huntComplete) return <PlayEmpty />;

  const celebrationOverlay = celebrationRequested ? (
    <Celebration
      show={celebration.show}
      message={celebration.message}
      subMessage={celebration.sub}
      intensity={celebration.intensity}
      onComplete={celebration.close}
    />
  ) : null;

  if (session.huntComplete) {
    return (
      <main className="fixed inset-0 z-[51] overflow-hidden bg-juniper-deep">
        {celebrationOverlay}
        <HuntSummary
          huntId={huntIdString}
          summary={session.huntSummary}
          totalStops={session.finds.length}
          hideScores={!!session.huntMeta.hide_scores}
        />
        {/* The last find of a hunt can be the one that opens a survey. */}
        <SurveyReadyPrompt findsDone={session.completedFinds.size} hold={celebration.show} />
      </main>
    );
  }

  return (
    <PlayScreen
      huntId={huntIdString}
      session={session}
      flow={flow}
      overlays={
        <>
          {celebrationOverlay}
          {/* Same trigger, copy and events as before (storyline S6); its
              bottom position is unchanged, and the results screen keeps its
              buttons clear of it. */}
          {flow.privacyNotice && (
            <PrivacyNoticeToast key={flow.privacyNotice.id} notice={flow.privacyNotice} onClose={flow.closePrivacyNotice} />
          )}
          <SunsetBanner
            point={sunsetPoint(session.finds, session.huntCenter)}
            startedAt={session.sessionStartedAt}
            sessionKey={session.sessionId ?? huntIdString ?? "unknown"}
          />
          <SpeedGuard
            active={flow.step === "navigate"}
            vehicle={flow.vehicle}
            huntId={huntIdString}
            sessionId={session.sessionId}
          />
          {/* Survey 2 after the 3rd find, Survey 3 after the 6th; waits while
              the celebration or the privacy notice is up. */}
          <SurveyReadyPrompt
            findsDone={session.completedFinds.size}
            hold={celebration.show || !!flow.privacyNotice}
          />
        </>
      }
    />
  );
}
