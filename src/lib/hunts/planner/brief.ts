import type { Place } from "@/lib/hunts/places/place-pack";
import { CLUE_WORDS, READING_GRADE_MAX } from "@/lib/hunts/quality/thresholds";
import type { HazardFlag } from "@/lib/safety/hazards";
import type { TargetAudience } from "@/lib/types/enums";
import { WRONG_ANSWERS } from "./limits";
import type { AnswerSource, PlannedChallengeType, WriteSlot } from "./types";

/** The words around a plan: the safety notes, which code writes, and the small pieces a writer fills in. */

/** Code writes these so that no writer can soften or forget one. None of them says a place is safe. */
const SAFETY_NOTES: Record<Exclude<HazardFlag, "permission_obtained">, string> = {
  near_traffic: "A road runs close by. Stay on the walk and watch for cars.",
  near_water: "There is water close by. Stay back from the edge.",
  steep_or_uneven: "The ground is steep or uneven here. Watch your step.",
  unlit_at_night: "It is dark here at night. Come in daylight.",
  limited_hours: "Check the opening hours before you go.",
};

export function safetyNote(flags: readonly HazardFlag[], hours: Place["access"]["hours"]): string | null {
  const notes = flags.flatMap((flag) => (flag === "permission_obtained" ? [] : [SAFETY_NOTES[flag]]));
  return notes.length === 0 ? null : [...notes, ...(hours ? [`Hours: ${hours.text}`] : [])].join(" ");
}

export const HUNT_SLOTS: WriteSlot[] = [
  { field: "title", ask: "The hunt's title: not just the area, and not \"... Scavenger Hunt\"." },
  { field: "description", ask: "One to three sentences: who needs help, and why now." },
  { field: "theme", ask: "The story in a few words." },
  { field: "narrative", ask: "The premise in one to three sentences: a character or a mystery, and what is lost if nobody helps." },
];

export function huntRules(audience: TargetAudience): string[] {
  return [
    "State nothing about a place that is not in that stop's facts, odd detail or sight.",
    "Respect each stop's avoid list and every note on a fact.",
    "Don't mention anything in doNotMention.",
    "Bring the story's character or mystery back at every stop.",
    "Never ask players to climb, enter water, cross a road, go into a private area, or touch or ring anything.",
    `Keep it easy to read aloud: US grade ${READING_GRADE_MAX[audience]} or below, and no stock phrases such as "hidden gem".`,
  ];
}

const QUESTIONS: Record<PlannedChallengeType, string> = {
  multiple_choice: "A question about the story that the fact in the primer settles, with one small step of thought.",
  numeric_entry: "A question whose only right answer is the number in answer.value.",
  sorting_ordering: "Ask players to put the events in order, earliest first.",
  photo_observation: "Ask for a photo of the sight, for a reason that belongs to the story.",
  short_text: "Send them to the sight (\"Look at the ...\", \"Read the ...\" or \"Find the ...\"), then ask for one or two sentences only someone standing there could write.",
  creative_writing: "Ask for a few sentences in the voice of someone in the story.",
};

const PRIMER_SLOT: Record<Exclude<AnswerSource["kind"], "open">, string> = {
  number: "title and text. The story's narrator retells the fact and gives the number in digits.",
  words: "title and text. The story's narrator tells the whole fact plainly, without drawing the conclusion.",
  order: "title and text. Lead in to the events; the dated list is added for you.",
};

/** The app shows a stop's primer, then its clue, then its challenge on arrival. */
const PRIMER_ORDER = "Players read this BEFORE the clue, so don't name the place or say where it is.";

const ANSWER_SLOTS: Record<AnswerSource["kind"], WriteSlot[]> = {
  open: [],
  number: [{ field: "unit", ask: "What the number counts, in a word or two." }],
  words: [
    { field: "correct_answer", ask: "Two to ten words. What the fact shows, in words the primer does not use." },
    { field: "wrong_answers", ask: `${WRONG_ANSWERS} answers that somebody who only skimmed the primer would pick. Each uses something the primer mentions, and reading it properly rules it out. About as long as the right one.` },
  ],
  order: [{ field: "labels", ask: "For each event, by fact id: a name of two to six words, with no commas and no years." }],
};

export interface StopBrief {
  audience: TargetAudience;
  type: PlannedChallengeType;
  answer: AnswerSource;
  callBackTo: readonly number[];
}

export function stopSlots({ audience, type, answer, callBackTo }: StopBrief): WriteSlot[] {
  const { min, max } = CLUE_WORDS[audience];
  const isLast = callBackTo.length > 0;
  const ending = `Ask them to write how the story ends, in two to four sentences, with one thing in it that they can see from there. Bring back the details of stops ${callBackTo.join(" and ")}.`;
  return [
    { field: "clue", ask: `${min} to ${max} words that lead here, built on the odd detail, without the place's name, initials or aliases.` },
    { field: "hints", ask: "Two hints: a nudge, then what to look for. Neither names the place; the third hint, its name, is added for you." },
    ...(answer.kind === "open" ? [] : [{ field: "primer", ask: `${PRIMER_SLOT[answer.kind]} ${PRIMER_ORDER}` }]),
    { field: "task_title", ask: "A short title for the challenge." },
    { field: "question", ask: isLast ? ending : QUESTIONS[type] },
    ...ANSWER_SLOTS[answer.kind],
    { field: "challenge_hints", ask: "Three hints: a nudge, the method, then nearly the answer. The first two must not give it away." },
  ];
}
