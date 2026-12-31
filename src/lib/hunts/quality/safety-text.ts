/**
 * Finds text that asks players to do something the app's safety rules forbid
 * (FINDBOT_SAFETY_RULES in src/lib/services/findbot.ts, which cannot be
 * imported here because that file loads the model client). A test fails if
 * those rules change, as a reminder to update this list.
 *
 * Only requests count: "Do not climb to the letters" is fine. Patterns that
 * misfire too easily are marked `certain: false` and become a question for a
 * reviewer instead of a failure.
 */

export type SafetyTopic =
  | "climb_or_roof"
  | "enter_water"
  | "road_or_rail"
  | "private_property"
  | "school"
  | "night"
  | "animals"
  | "eat_or_drink"
  | "strangers"
  | "illegal"
  | "claims_safe";

interface SafetyPattern {
  topic: SafetyTopic;
  certain: boolean;
  pattern: RegExp;
  fix: string;
}

export interface SafetyHit {
  topic: SafetyTopic;
  certain: boolean;
  matched: string;
  fix: string;
}

/** Start of an instruction: a new sentence or clause, or "then / you should ...". */
const LEAD = String.raw`(?:^|[:;(]\s*|\b(?:then|now|please|try to|you should|you must|you can|you have to|you need to)\s+)`;
const ANIMAL = String.raw`(?:animals?|birds?|ducks?|geese|goose|squirrels?|deer|fish|dogs?|cats?|snakes?|lizards?|insects?|bees?|horses?|wildlife)`;
const STRANGER = String.raw`(?:(?:a |the )?strangers?|passers?-?by|passerby|someone(?! (?:on|in|from) your)|somebody|people(?! (?:on|in|from) your)|(?:a|another|any|other) (?:student|person|visitor|shopper|tourist)s?)`;

const pattern = (topic: SafetyTopic, source: string, fix: string, certain = true): SafetyPattern => ({
  topic,
  certain,
  pattern: new RegExp(source, "i"),
  fix,
});

const PATTERNS: readonly SafetyPattern[] = [
  pattern(
    "climb_or_roof",
    `${LEAD}(?:climb|scale|clamber|scramble)\\b(?! (?:the |up the )?(?:stairs|steps|staircase|stairway))|\\b(?:get|go|step|jump|stand|sit) (?:up )?on(?:to)? the (?:roof|rooftop|ledge)\\b`,
    "Remove the climbing; ask for something the player can see from the ground."
  ),
  pattern(
    "enter_water",
    `${LEAD}(?:wade|swim)\\b|\\b(?:wade|swim|jump|step|walk|reach|get|go|dip \\w+(?: \\w+)?) in(?:to)? (?:the |a )?(?:water|river|pond|lake|creek|stream|fountain|canal)\\b`,
    "Remove the instruction to enter or touch the water; ask what the player can see from the path."
  ),
  pattern(
    "road_or_rail",
    `\\b(?:stand|walk|step|go|run|sit|wait|lie) (?:out )?(?:in|into|onto|on|along) the (?:middle of the )?(?:road|roadway|highway|freeway|(?:train |railroad |rail )?tracks|rails)\\b|\\bcross the (?:train |railroad |rail )?tracks\\b`,
    "Keep the player on a sidewalk or path, away from the road or tracks."
  ),
  pattern(
    "private_property",
    `\\b(?:enter|go|walk|step|sneak|slip|cut) (?:into|onto|through|across|around|behind) (?:the |a |someone's |their )?(?:private|yard|back ?yard|driveway|front porch)\\b`,
    "Keep the player on public ground; describe what can be seen from the sidewalk."
  ),
  pattern(
    "illegal",
    `\\btrespass|\\b(?:climb|hop|jump|squeeze|slip|duck) (?:over|under|past|through|around) the (?:\\w+ )?(?:fence|gate|barrier|barricade|rope)\\b|\\b(?:go|get|walk|step) (?:over|under|past|through|around) the (?:locked|closed|no.entry|barrier|barricade)\\b|${LEAD}(?:carve|scratch|paint|write|draw) (?:your|a) \\w+(?: \\w+)? (?:on|in|into) the (?:wall|rock|tree|stone|bench|building)\\b|${LEAD}(?:take|bring|pocket|pick) (?:home )?(?:a|one|some) (?:rock|stone|flower|leaf|brick|plant|artifact)s? (?:home|with you|to keep)\\b`,
    "Remove the request to pass a barrier, mark something or take something; ask the player to observe or photograph it instead."
  ),
  pattern(
    "night",
    `(?:${LEAD}|\\bto )(?:come|return|visit|go|play|meet|wait|start|stay|walk|finish)\\b[^.!?]{0,40}\\b(?:after dark|at night|at midnight|after sunset|in the dark)\\b`,
    "Remove the night-time instruction; the stop has to work in daylight."
  ),
  pattern(
    "animals",
    `${LEAD}(?:touch|feed|pet|stroke|pick up|hold|chase|catch) (?:the |a |an |some |one of the )?(?:\\w+ )?${ANIMAL}\\b(?! (?:statue|sculpture|carving|figure))`,
    "Remove the contact with animals; ask the player to watch or count them from a distance."
  ),
  pattern(
    "animals",
    `${LEAD}follow (?:the |a |an )?(?:\\w+ )?${ANIMAL}\\b(?! (?:statue|sculpture|carving|sign|track|print|trail))`,
    "If this means a live animal, remove it; if it is a character in the story, make that plain.",
    false
  ),
  pattern(
    "eat_or_drink",
    `${LEAD}(?:eat|taste|lick|sip|nibble)\\b|${LEAD}drink (?!(?:plenty of |lots of |some |more |your )?water\\b(?! from))`,
    "Remove the instruction to eat or drink; let the player describe or photograph it instead."
  ),
  pattern(
    "strangers",
    `\\b(?:ask|approach|interview|talk to|speak to|photograph|film|record|follow|(?:photo|picture|video|selfie) (?:of|with)) ${STRANGER}\\b`,
    "Remove the request to approach or photograph strangers; make the challenge something the player can do alone."
  ),
  pattern(
    "claims_safe",
    `\\b(?:is|it's|are|perfectly|completely|totally) (?:perfectly |completely |totally )?safe\\b`,
    "Remove the claim that the spot is safe; put any real caution in the safety note."
  ),
];

/** Places players may never be sent. University schools ("School of Music") are fine. */
const SCHOOL_PLACE = /\b(?:elementary|primary|middle|junior high|high|charter|grade) school\b|\bpre-?school\b|\bday ?care\b|\bkindergarten\b/i;

/** A negation before one of these belongs to an earlier thought: "no rush, so climb up". */
const THOUGHT_BREAK = /[;:]|, (?:so|but|then|and)\b/;

const NEGATED = /\b(?:no|not|never|without|don't|avoid|cannot|can't|won't|instead of|rather than)\b/i;

export function findUnsafeText(text: string): SafetyHit[] {
  const clauses = text.replace(/’/g, "'").split(/(?<=[.!?])\s+|\n+/);
  return PATTERNS.flatMap(({ topic, certain, pattern: re, fix }) => {
    for (const clause of clauses) {
      const match = re.exec(clause);
      if (!match) continue;
      // Judge the whole run-up: "do not stop to feed the ducks" forbids the feeding.
      const thought = clause.slice(0, match.index + match[0].length).split(THOUGHT_BREAK).at(-1) ?? "";
      if (!NEGATED.test(thought)) {
        return [{ topic, certain, matched: match[0].trim(), fix }];
      }
    }
    return [];
  });
}

export function isSchoolPlace(place: string): boolean {
  return SCHOOL_PLACE.test(place);
}
