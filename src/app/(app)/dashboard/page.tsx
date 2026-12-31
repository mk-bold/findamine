import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getAuthId, getViewerRow } from "@/lib/auth/viewer";
import { homeInvitePrompt, showsMyHunts } from "@/lib/hunts/builder-rules";
import { getViewerBuilderAccess } from "@/lib/hunts/viewer-builder-access";
import { ResumeCard } from "@/components/home/resume-card";
import { WeeklyCard } from "@/components/home/weekly-card";
import { StudySurveyCard } from "@/components/home/study-survey-card";
import { NearYou, NearYouSkeleton } from "@/components/home/near-you";
import { FriendsActivity } from "@/components/home/friends-activity";
import { BuilderInviteCard, BuilderInviteLink, YourHunts } from "@/components/home/your-hunts";
import { ClassHunts } from "@/components/home/class-hunts";
import { loadClassHunts, loadCreatorHunts, loadNearHunts } from "@/components/home/home-queries";
import { bandForUser } from "@/lib/utils/age-band";
import type { AgeBand } from "@/lib/themes/tokens";

/**
 * Home: "what should I do next?" (OVERHAUL_PLAN.md §4.2, Main.dc.html).
 * The greeting is rendered by components/layout/top-bar.tsx, just below the
 * sticky logo + bell bar. Every section here uses the same box (mx-4, with
 * SectionHeader px-1) so headings and cards share one left and right edge.
 *
 * Order: resume card → weekly ring → From your classes (only for players in a
 * class that has something to play) → Near you → Friends → (people with hunt building
 * access) Your hunts.
 * The old shortcut rows are gone: Badges, Teams and Social are in Profile;
 * My Hunts is a tab for people who can build.
 */
export default async function HomePage() {
  // Shared with the (app) layout for this request: no extra auth or profile queries.
  const authId = await getAuthId();
  if (!authId) redirect("/login");

  const profile = await getViewerRow();
  if (!profile) redirect("/login");

  const band = bandForUser(profile.effective_band, profile.role);
  const builderAccess = await getViewerBuilderAccess();
  const invitePrompt = homeInvitePrompt(profile.role, builderAccess);

  return (
    <main className="mx-auto max-w-3xl pb-4">
      <ResumeCard />
      <StudySurveyCard />
      <WeeklyCard />
      <Suspense fallback={null}>
        <ClassHuntsSection userId={profile.id} />
      </Suspense>
      <Suspense fallback={<NearYouSkeleton />}>
        <NearYouSection band={band} role={profile.role} />
      </Suspense>
      <FriendsActivity canKudos={profile.role !== "child"} />
      {showsMyHunts(builderAccess) && (
        <Suspense fallback={null}>
          <YourHuntsSection userId={profile.id} canBuild={builderAccess.canBuild} />
        </Suspense>
      )}
      {invitePrompt === "card" && <BuilderInviteCard />}
      {invitePrompt === "link" && <BuilderInviteLink />}
    </main>
  );
}

async function ClassHuntsSection({ userId }: { userId: string }) {
  const db = await createSupabaseServiceClient();
  const hunts = await loadClassHunts(db, userId);
  return <ClassHunts hunts={hunts} />;
}

async function NearYouSection({ band, role }: { band: AgeBand; role: string }) {
  const db = await createSupabaseServiceClient();
  const hunts = await loadNearHunts(db, band, role);
  return <NearYou hunts={hunts} />;
}

async function YourHuntsSection({ userId, canBuild }: { userId: string; canBuild: boolean }) {
  const db = await createSupabaseServiceClient();
  const { hunts, total } = await loadCreatorHunts(db, userId);
  return <YourHunts hunts={hunts} total={total} canBuild={canBuild} />;
}
