import { withClueDelivery } from "@/lib/play/clue-delivery";
import { withNavigationHelp } from "@/lib/play/navigation-help";

/** What a hunt starts as when only its place has been given. Each can be changed in Settings until it is submitted. */

export const UNTITLED = "Untitled hunt";

export function newHuntBody(center: { lat: number; lng: number } | null): Record<string, unknown> {
  return {
    title: UNTITLED,
    target_audience: "adults",
    play_mode: "solo",
    identity_mode: "codename_assigned",
    center_latitude: center?.lat ?? null,
    center_longitude: center?.lng ?? null,
    metadata: withNavigationHelp(withClueDelivery({}, "fixed_order"), "easy"),
  };
}

export const workspacePath = (huntId: string): string => `/dashboard/hunts/${huntId}/build`;
