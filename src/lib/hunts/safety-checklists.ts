/**
 * The creator's publish checklist (plan 7.3, decision D12) and the reviewer's
 * checklist (plan 7.5). Each item is its own checkbox; the publish and review
 * routes refuse unless every item id is sent, and record the ids and the
 * version in public.hunt_safety_checks (migration 093).
 *
 * Bump the version whenever an item's wording changes, so a stored record
 * always names the text the person saw.
 */

export interface ChecklistItem {
  id: string;
  text: string;
}

export const PUBLISH_CHECKLIST_VERSION = 2;

export const PUBLISH_CHECKLIST: readonly ChecklistItem[] = [
  {
    id: "visited",
    text: "I have been to every stop myself, or I know each place first-hand, and I checked it recently.",
  },
  {
    id: "public_or_permission",
    text: "Every stop is in a place open to the public at the times this hunt runs, or I have the owner's or manager's permission.",
  },
  {
    id: "safe_route",
    text: "Players can reach every stop on sidewalks, paths or open public ground, using crosswalks, without climbing, crossing fences, or entering water, roadways, rail lines, rooftops, construction or closed areas.",
  },
  {
    id: "no_sensitive_sites",
    text: "No stop is at a private home, a K-12 school or daycare (unless this is my own class's hunt and my school approved it), or a security, military or emergency-service site, and no stop would put a group of players in a doorway, driveway or traffic.",
  },
  {
    id: "safe_challenges",
    text: "No challenge asks players to climb, enter water, run, touch animals, eat or drink anything, photograph strangers, or break a rule or law.",
  },
  {
    id: "no_physical_objects",
    text: "No stop hides or leaves any physical object, box or container at the place.",
  },
  {
    id: "notes_and_daylight",
    text: "Stops near traffic, water, drop-offs or uneven ground have a safety note, and I marked the hunt \"daylight only\" if any stop is unsafe in the dark.",
  },
  {
    id: "fits_audience",
    text: "The distance, terrain and timing suit the audience I chose. If children will play, the hunt assumes an adult is with them.",
  },
  {
    id: "checked_findbot",
    text: "I read and checked everything FindBot wrote for this hunt.",
  },
  {
    id: "will_fix",
    text: "If I learn a stop has become unsafe, I will fix or unpublish the hunt.",
  },
];

/** The line right above the Submit button. */
export const PUBLISH_RESPONSIBILITY_LINE =
  "I am responsible for this hunt and the places it sends people. I agree to the creator rules in the Terms of Use.";

export const REVIEW_CHECKLIST_VERSION = 1;

export const REVIEW_CHECKLIST: readonly ChecklistItem[] = [
  { id: "pins_checked", text: "I checked every pin on the map and the satellite view." },
  {
    id: "no_obvious_hazard_site",
    text: "No stop is on an obvious private home, school, rail line, highway or water edge, or within 40 meters of a private home.",
  },
  { id: "challenges_safe", text: "No clue or challenge asks for a risky or illegal act." },
  { id: "notes_present", text: "Stops that need a safety note have one." },
  { id: "audience_daylight_fit", text: "The audience and daylight settings fit the stops." },
];

/** A note for reviewers, shown with the checklist (plan 7.5). */
export const REVIEW_SCOPE_NOTE =
  "This review screens for obvious problems from the map and the text. Reviewers do not visit stops.";

/**
 * The item ids from `value` that belong to `list`, de-duplicated, and whether
 * every item was ticked.
 */
export function readChecklist(
  value: unknown,
  list: readonly ChecklistItem[]
): { items: string[]; complete: boolean; missing: string[] } {
  const sent = new Set(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  const items = list.filter((item) => sent.has(item.id)).map((item) => item.id);
  const missing = list.filter((item) => !sent.has(item.id)).map((item) => item.id);
  return { items, complete: missing.length === 0, missing };
}
