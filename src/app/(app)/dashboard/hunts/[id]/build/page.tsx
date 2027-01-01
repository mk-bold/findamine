import { notFound, redirect } from "next/navigation";
import WorkspacePage from "@/components/hunts/workspace/workspace-page";
import { getViewerRow } from "@/lib/auth/viewer";
import { hasCreatorPro } from "@/lib/billing/creator-pro";
import { getViewerBuilderAccess } from "@/lib/hunts/viewer-builder-access";
import { canUseHuntWorkspace } from "@/lib/hunts/workspace/flag";

/**
 * The new hunt builder. It exists only for people canUseHuntWorkspace
 * lets in. Every read and write goes through the hunt API, which checks building access and
 * ownership itself; the check here only saves showing an empty screen.
 */
export default async function BuildHuntPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewerRow();
  if (!viewer || !canUseHuntWorkspace(viewer)) notFound();
  const { id } = await params;
  const { canBuild } = await getViewerBuilderAccess();
  if (!canBuild) redirect(`/dashboard/hunts/${id}`);
  // Only decides what the page offers. If the plan can't be read, offer nothing; the route checks again.
  const creatorPro = await hasCreatorPro(viewer).catch(() => false);
  return <WorkspacePage huntId={id} viewerId={viewer.id} creatorPro={creatorPro} />;
}
