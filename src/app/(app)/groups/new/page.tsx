import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CreateGroup } from "@/components/groups/create-group";
import { groupsEnabled } from "@/lib/groups/flag";
import { groupMetadata } from "@/lib/groups/page";
import { GROUP_SHARING_VERSION } from "@/lib/groups/sharing-notice";

export function generateMetadata(): Metadata {
  return groupMetadata("Start a group");
}

export default function NewGroupPage() {
  if (!groupsEnabled()) notFound();
  return <CreateGroup sharingVersion={GROUP_SHARING_VERSION} />;
}
