import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GroupHome } from "@/components/groups/group-home";
import { groupsEnabled } from "@/lib/groups/flag";
import { groupMetadata } from "@/lib/groups/page";

/** Not the group's name: only a member may learn it, and the page itself doesn't check. */
export function generateMetadata(): Metadata {
  return groupMetadata("Group");
}

export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ joined?: string | string[] }>;
}) {
  if (!groupsEnabled()) notFound();
  const [{ id }, { joined }] = await Promise.all([params, searchParams]);
  return <GroupHome key={id} groupId={id} justJoined={joined === "1"} />;
}
