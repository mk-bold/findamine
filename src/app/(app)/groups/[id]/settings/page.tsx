import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GroupSettings } from "@/components/groups/group-settings";
import { groupsEnabled } from "@/lib/groups/flag";
import { groupMetadata } from "@/lib/groups/page";

export function generateMetadata(): Metadata {
  return groupMetadata("Group settings");
}

export default async function GroupSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  if (!groupsEnabled()) notFound();
  const { id } = await params;
  return <GroupSettings key={id} groupId={id} />;
}
