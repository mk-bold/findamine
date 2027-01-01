/** Numbers the hunt writer uses. All are first guesses. */

/** Then a person takes over: a small model that has missed three times keeps missing. */
export const MAX_TRIES = 3;

export const PREMISES = 3;
export const VOICE_SAMPLES = 4;

/** Lines a fact reader may object to at one stop. */
export const MAX_CLAIMS = 3;

/** The narrator's habit is offered to one clue and one challenge in this many. */
export const HABIT_EVERY = 3;

/** Times the outline may be read and written again before anything is styled. */
export const OUTLINE_ROUNDS = 2;
/** Times one stop may be corrected and read again in one go. What is left then goes to a person. */
export const MAX_CORRECTIONS = 2;
/** Times the whole hunt is read by somebody who knows nothing of it. */
export const COLD_ROUNDS = 2;
/** Pieces written again after one cold reading. */
export const MAX_RECASTS = 3;
/** Words a cold reader's account must share with the outline to count as the same thing. */
export const SAME_IDEA_WORDS = 2;

/** More people than this, and somebody reading on a phone loses track. */
export const MAX_PEOPLE = 2;
/** Words in the sentence that says what the hunt is. */
export const LINE_WORDS = 45;
export const BEAT_WORDS = 45;
/** The last one also says what really happened. */
export const LAST_BEAT_WORDS = 75;
/** One to say where things stand, one or two to point, one aside. */
export const CLUE_SENTENCES = 4;
/** Words in a question, which is read standing up. */
export const QUESTION_WORDS = 50;
/** A right answer that holds this share of its words from the primer can be found by matching words. */
export const MATCHED_ANSWER = 0.75;

/** This many words in a row, the same as in the prompt, means the example was copied and not learned from. */
export const COPIED_WORDS = 6;
/** The same for the facts of a stop. A plain fact has few ways to be said, so more of it may come back as it was. */
export const BRIEF_WORDS = 8;
/** A primer may retell a fact, but not paste it. */
export const PASTED_WORDS = 12;
/** This many in a row, the same as at another stop, reads as a template. */
export const REPEATED_WORDS = 5;

/** Words the odd detail and the stop's text must share, so the stop is really about it. */
export const ODD_DETAIL_WORDS = 2;

/** A right answer this much longer than every wrong one can be picked without reading. */
export const LONGEST_OPTION_RATIO = 1.6;

/** The last question holds the end of the story and a task. Longer than this, and it is a summary nobody reads standing up. */
export const ENDING_WORDS = 65;

/** Comparisons allowed in one piece before they become a tic. */
export const SIMILES_PER_PIECE = 1;

/** Suggestions given to the premise writer. */
export const NAMES_OFFERED = 6;

/** Nobody telling their own story was there before this. An old letter may be older. */
export const LIVING_MEMORY = 1940;

/** A few words over what was asked for aren't worth another try. */
export const WORDS_OVER = 1.3;

/** A multiple-choice question longer than this has started to explain the answer. */
export const CHOICE_QUESTION_WORDS = 30;
