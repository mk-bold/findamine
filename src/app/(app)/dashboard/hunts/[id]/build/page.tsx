import { notFound, redirect } from "next/navigation";
import WorkspacePage from "@/components/hunts/workspace/workspace-page";
import { getViewerRow } from "@/lib/auth/viewer";
import { getViewerBuilderAccess } from "@/lib/hunts/viewer-builder-access";
import { huntWorkspaceEnabled } from "@/lib/hunts/workspace/flag";

/**
 * The new hunt builder. It exists only while its release flag is on. Every
 * read and write goes through the hunt API, which checks building access and
 * ownership itself; the check here only saves showing an empty screen.
 */
export default async function BuildHuntPage({ params }: { params: Promise<{ id: string }> }) {
  if (!huntWorkspaceEnabled()) notFound();
  const { id } = await params;
  const viewer = await getViewerRow();
  const { canBuild } = await getViewerBuilderAccess();
  if (!viewer || !canBuild) redirect(`/dashboard/hunts/${id}`);
  return <WorkspacePage huntId={id} viewerId={viewer.id} />;
}
