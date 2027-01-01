import { withClueDelivery } from "@/lib/play/clue-delivery";
import { NEW_HUNT_NAVIGATION_HELP, withNavigationHelp } from "@/lib/play/navigation-help";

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
    needs_walk: true,
    metadata: withNavigationHelp(withClueDelivery({}, "fixed_order"), NEW_HUNT_NAVIGATION_HELP),
  };
}

export const workspacePath = (huntId: string): string => `/dashboard/hunts/${huntId}/build`;

/** The phone screen for standing at each stop. */
export const walkPath = (huntId: string): string => `/dashboard/hunts/${huntId}/walk`;

export const isWorkspacePath = (pathname: string | null): boolean => /^\/dashboard\/hunts\/[^/]+\/build\/?$/.test(pathname ?? "");

/** The new-hunt page can show either start: `?form=workspace` or `?form=full`. */
export const START_WORKSPACE_PATH = "/dashboard/hunts/new?form=workspace";
export const START_FULL_FORM_PATH = "/dashboard/hunts/new?form=full";
