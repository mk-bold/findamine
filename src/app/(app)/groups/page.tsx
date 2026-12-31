import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GroupsView } from "@/components/groups/groups-view";
import { groupsEnabled } from "@/lib/groups/flag";
import { groupMetadata } from "@/lib/groups/page";

export function generateMetadata(): Metadata {
  return groupMetadata("Groups");
}

/** Who may use groups is the API's answer, which the view shows; the page only checks the release switch. */
export default function GroupsPage() {
  if (!groupsEnabled()) notFound();
  return <GroupsView />;
}
