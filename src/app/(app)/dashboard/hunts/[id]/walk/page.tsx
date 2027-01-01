import { notFound, redirect } from "next/navigation";
import WalkPage from "@/components/hunts/workspace/walk-page";
import { getViewerRow } from "@/lib/auth/viewer";
import { getViewerBuilderAccess } from "@/lib/hunts/viewer-builder-access";
import { canUseHuntWorkspace } from "@/lib/hunts/workspace/flag";

/** Walking a hunt on a phone. Same rules as the builder page; the API checks access and ownership itself. */
export default async function WalkHuntPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewerRow();
  if (!viewer || !canUseHuntWorkspace(viewer)) notFound();
  const { id } = await params;
  const { canBuild } = await getViewerBuilderAccess();
  if (!canBuild) redirect(`/dashboard/hunts/${id}`);
  return <WalkPage huntId={id} viewerId={viewer.id} />;
}
