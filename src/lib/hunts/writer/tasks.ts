import type { PlannedStop } from "@/lib/hunts/planner";

/** What a player does for each kind of challenge, and words that show the question asks for it. */
export const TASKS: Record<PlannedStop["file"]["type"], { is: string; asks: RegExp }> = {
  photo_observation: { is: "the player takes one photo", asks: /\b(?:photo\w*|picture|snap|shot)\b/i },
  short_text: { is: "the player types one or two sentences about something in front of them", asks: /\b(?:tell|write|say|describe|sentences?|explain|name)\b/i },
  creative_writing: {
    is: "the player makes something up and writes a few sentences, as somebody in the story",
    asks: /\b(?:write|draft|finish|make up|invent|compose|reply)\b/i,
  },
  multiple_choice: {
    is: "the player reads the primer, then taps one of three short answers. Ask one plain question with one question mark. Each of the three has to make sense as a reply to it",
    asks: /^(?![^]*\b(?:tell me|write|sentences?|photo)\b)[^?]*\?[^?]*$/i,
  },
  numeric_entry: { is: "the player reads the primer, then types a number", asks: /\bhow (?:many|much|long|far|old|high|tall|heavy)\b|\bnumber\b/i },
  sorting_ordering: { is: "the player puts events in order, earliest first", asks: /\b(?:order|first|earliest|oldest)\b/i },
};
