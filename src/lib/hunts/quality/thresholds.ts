import type { ChallengeType, TargetAudience } from "@/lib/types/enums";

/**
 * Every number the checker uses. All are FIRST GUESSES, to be calibrated
 * against hunts people have played and rated. Change them here, nowhere else.
 */

/** Types real players have not tried yet. Remove one once it has been played for real. */
export const UNTRIED_CHALLENGE_TYPES: readonly ChallengeType[] = [
  "team_debate",
  "data_collection",
  "sketch_draw",
  "audio_response",
];

/** The play screen reveals clue hints one at a time; three gives a nudge, a pointer and a rescue. */
export const CLUE_HINT_COUNT = 3;

/** The second hint may say who the place is named for: a real lead, but still a step short of the name. Counted from zero. */
export const NAMESAKE_HINT_INDEX = 1;

/** Text answers are matched exactly, so nobody will type a longer key word for word. */
export const MAX_TEXT_KEY_WORDS = 3;

/** Share of the answer's words that must appear in one primer to call it stated. Lower lets paraphrases slip by unread. */
export const FACT_WORD_MATCH = 0.75;

/** Same idea for matching an ordering item to a dated or timed primer line, which is shorter and looser. */
export const DATED_ITEM_MATCH = 0.6;

/** A challenge hint holding this share of the answer's words may have told the player the answer; a reader decides. */
export const HINT_GIVEAWAY_MATCH = 0.8;

/** Smaller numbers turn up in hints by chance ("both of the 2 dates"), so a reader decides about those. */
export const HINT_NUMBER_MIN = 10;

/** Fewer than 4 stops has no middle; more than 8 outlasts most people's patience on foot. */
export const STOP_COUNT = { idealMin: 4, idealMax: 8, hardMin: 2, hardMax: 12 };

/** Streets and paths are longer than the straight line between pins. */
export const DETOUR_FACTOR = 1.3;

/** An easy stroll with stops to look at the phone, slower than the usual 80 m a minute. */
export const WALK_METERS_PER_MINUTE = 70;

/** Finding the exact spot, reading the clue and the primer. */
export const MINUTES_PER_STOP = 2;

/** Time to do each challenge once the player understands it. */
export const CHALLENGE_MINUTES: Record<ChallengeType, number> = {
  multiple_choice: 1.5,
  numeric_entry: 2.5,
  sorting_ordering: 2,
  photo_observation: 2.5,
  short_text: 3,
  creative_writing: 5,
  data_collection: 5,
  sketch_draw: 5,
  audio_response: 3,
  team_debate: 8,
};

/** Total walk in metres: full marks up to `good`, none from `bad`. Children tire first. */
export const WALK_METERS: Record<TargetAudience, { good: number; bad: number }> = {
  kids: { good: 1600, bad: 3200 },
  family: { good: 2400, bad: 4800 },
  teens: { good: 3200, bad: 6400 },
  adults: { good: 3200, bad: 6400 },
  all: { good: 2400, bad: 4800 },
};

/** One leg in metres: about 9 minutes is fine, about 20 with nothing happening is not. */
export const LEG_METERS = { good: 650, bad: 1400 };

/** Stated minutes may be off by a quarter before players notice; off by three quarters is misleading. */
export const DURATION_ERROR = { good: 0.25, bad: 0.75 };

/** Route length over the shortest route with the same start and finish. */
export const BACKTRACK_RATIO = { good: 1.2, bad: 1.8 };

/** Above this many stops the shortest route takes too long to compute while someone types. */
export const BACKTRACK_MAX_STOPS = 9;

/** Three kinds of challenge in five stops feels varied; more than four kinds adds little. */
export const VARIETY = { shareOfStops: 0.6, maxNeeded: 4 };

/** Kinds of challenge a hunt with this many stops needs for full marks. */
export function varietyNeeded(stops: number): number {
  return Math.min(VARIETY.maxNeeded, Math.ceil(stops * VARIETY.shareOfStops));
}

/** Under half the stops needing you there, the hunt could be played from a couch. */
export const ON_SITE_SHARE = 0.5;

/** The app offers up to four challenge hints; three covers nudge, method and near-answer. */
export const CHALLENGE_HINT_MIN = 3;

/** Highest US school grade the text should read at. Text read while walking should be easier than the reader's level. */
export const READING_GRADE_MAX: Record<TargetAudience, number> = {
  kids: 5,
  family: 7,
  teens: 8,
  adults: 10,
  all: 7,
};

/** Words in a clue: shorter has no room for a detail, longer does not get read outdoors. */
export const CLUE_WORDS: Record<TargetAudience, { min: number; max: number }> = {
  kids: { min: 8, max: 30 },
  family: { min: 10, max: 40 },
  teens: { min: 12, max: 45 },
  adults: { min: 12, max: 50 },
  all: { min: 10, max: 40 },
};

/** Marks lost per stock phrase: four in one hunt reads as machine-written. */
export const STOCK_PHRASE_PENALTY = 0.25;

/** Two clues in five may open with the same word; all of them doing so is a template. */
export const SAME_OPENING_SHARE = { good: 0.4, bad: 1 };

/** Concrete words (numbers, names, colours, materials, sounds) a clue needs. The word list is short, so a clue with none gets a note, not a lower score. */
export const CONCRETE_PER_CLUE = 1;

/** Share of stops that should mention the story. Not all: a breather is fine. */
export const STORY_STOP_SHARE = 0.8;

/** Earlier details the last stop should bring back. One can be a coincidence. */
export const CALLBACK_TERMS = 2;

/** How much each rule counts within its own score. 2 = players notice at once. */
export const PLAYABILITY_WEIGHTS = {
  "stop-count": 1,
  "walk-distance": 2,
  "longest-leg": 1,
  "duration-honest": 2,
  backtracking: 1,
  "challenge-variety": 1,
  "on-site-share": 2,
  "hint-ladder": 1,
  "challenge-hints": 1,
  "reading-level": 1,
  "clue-length": 1,
} as const;

export const PERSONALITY_WEIGHTS = {
  "stock-phrases": 2,
  "clue-openings": 1,
  "story-thread": 2,
  "final-callback": 2,
  "generic-title": 1,
} as const;
