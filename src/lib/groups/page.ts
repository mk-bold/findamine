import type { Metadata } from "next";
import { groupsEnabled } from "./flag";

/** A group screen's title. Nothing while groups are switched off, so the "not found" page gives nothing away. */
export function groupMetadata(title: string): Metadata {
  if (!groupsEnabled()) return {};
  return { title, robots: { index: false, follow: false } };
}
