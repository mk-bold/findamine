import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InvitePeople } from "@/components/groups/invite-people";
import { groupsEnabled } from "@/lib/groups/flag";
import { groupMetadata } from "@/lib/groups/page";

export function generateMetadata(): Metadata {
  return groupMetadata("Invite people");
}

export default async function GroupInvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ new?: string | string[] }>;
}) {
  if (!groupsEnabled()) notFound();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <InvitePeople key={id} groupId={id} justCreated={query.new === "1"} />;
}
