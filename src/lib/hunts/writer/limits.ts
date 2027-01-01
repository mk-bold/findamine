/** Numbers the hunt writer uses. All are first guesses. */

/** Then a person takes over: a small model that has missed three times keeps missing. */
export const MAX_TRIES = 3;

export const PREMISES = 3;
export const VOICE_SAMPLES = 4;

/** Lines a fact reader may object to at one stop. */
export const MAX_CLAIMS = 3;

/** The narrator's habit is offered to one clue and one challenge in this many. */
export const HABIT_EVERY = 3;

/** Rounds of "find the flattest line". Each costs up to three small calls. */
export const JUDGE_ROUNDS = 2;

/** This many words in a row, the same as in the prompt, means the example was copied and not learned from. */
export const COPIED_WORDS = 6;
/** A primer may retell a fact, but not paste it. */
export const PASTED_WORDS = 12;
/** This many in a row, the same as at another stop, reads as a template. */
export const REPEATED_WORDS = 5;

/** Words the odd detail and the stop's text must share, so the stop is really about it. */
export const ODD_DETAIL_WORDS = 2;

/** A right answer this much longer than every wrong one can be picked without reading. */
export const LONGEST_OPTION_RATIO = 1.6;

/** Words one sentence may share with what the narrator wants and stands to lose, before it is telling the story so far again. */
export const BACKSTORY_WORDS = 3;

/** The last question holds the end of the story and a task. Longer than this, and it is a summary nobody reads standing up. */
export const ENDING_WORDS = 75;

/** Comparisons allowed in one piece before they become a tic. */
export const SIMILES_PER_PIECE = 1;

/** Sentence lengths, in words, for comparing the shape of two clues. */
export const SENTENCE_BUCKETS = { short: 5, medium: 12 };

/** Suggestions given to the premise writer. */
export const NAMES_OFFERED = 6;
