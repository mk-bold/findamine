import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JournalView } from "@/components/journal/journal-view";
import { getViewerRow } from "@/lib/auth/viewer";
import { isJournalEnabled, mayKeepJournal } from "@/lib/journal/entry";

export const metadata: Metadata = {
  title: "My Journal",
  robots: { index: false, follow: false },
};

/**
 * The discovery journal: private notes about what a player noticed. Hidden
 * (404) while the release flag is off. Child accounts see a short explanation
 * instead of the editor; the API refuses them as well.
 */
export default async function JournalPage() {
  if (!isJournalEnabled()) notFound();
  const viewer = await getViewerRow().catch(() => null);
  return <JournalView allowed={mayKeepJournal(viewer?.role)} />;
}
