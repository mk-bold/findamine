import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { InviteProblemView, InviteView } from "@/components/groups/invite-view";
import { getViewerRow } from "@/lib/auth/viewer";
import { groupsEnabled } from "@/lib/groups/flag";
import { INVITE_PROBLEMS } from "@/lib/groups/invite-rules";
import { previewInvite } from "@/lib/groups/invites";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, isUsableAccountStatus } from "@/lib/utils/api-auth";
import { groupInviteLimiter } from "@/lib/utils/rate-limit";

/**
 * Generic on purpose: chat apps fetch a link to build its preview, and the
 * group's name should not end up in one.
 */
export function generateMetadata(): Metadata {
  if (!groupsEnabled()) return {};
  return { title: "Group invite", robots: { index: false, follow: false } };
}

/**
 * Where an invite link lands. Opening it only looks: joining takes the button.
 * It sits outside the (app) group, whose pages send signed-out visitors to
 * sign-in, so that they see what they were invited to first.
 */
export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  if (!groupsEnabled()) notFound();
  const { code } = await params;

  try {
    await groupInviteLimiter.check({ headers: await headers() });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return <InviteProblemView title="Please wait a moment" message={error.message} homeHref="/" />;
  }

  const viewer = await getViewerRow();
  const viewerId = viewer && isUsableAccountStatus(viewer.status) ? viewer.id : null;
  const preview = await previewInvite(await createSupabaseServiceClient(), code, viewerId);

  if (preview.state === "open" && preview.group) {
    return (
      <InviteView code={code} group={preview.group} invitedBy={preview.invited_by} signedIn={viewerId !== null} />
    );
  }
  const problem = INVITE_PROBLEMS[preview.state === "open" ? "not_found" : preview.state];
  return (
    <InviteProblemView
      title={problem.title}
      message={problem.message}
      groupName={preview.group?.name}
      homeHref={preview.state === "already_member" ? "/groups" : viewerId ? "/dashboard" : "/"}
    />
  );
}
