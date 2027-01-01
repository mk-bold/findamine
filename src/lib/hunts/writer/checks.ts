import { fillPlan, type HuntWriting, type PlannedHunt, type PlannedStop, type StopWriting } from "@/lib/hunts/planner";
import { qualityInput } from "@/lib/hunts/file/plan";
import { checkHunt, normalizeHunt, type Finding } from "@/lib/hunts/quality";
import { containsPhrase, contentStems, overlap, sentences, wordCount } from "@/lib/hunts/quality/text";
import { HINT_GIVEAWAY_MATCH } from "@/lib/hunts/quality/thresholds";
import { findNewClaims } from "./claims";
import { findHabits, findRepeats, findSameness, findSameOpening, sharedRun } from "./habits";
import { BACKSTORY_WORDS, COPIED_WORDS, ENDING_WORDS, LONGEST_OPTION_RATIO, ODD_DETAIL_WORDS, PASTED_WORDS } from "./limits";
import { beatText, challengeText, challengeTitles, clueText, passage, placeText, storyText, toldBefore } from "./material";
import { TASKS } from "./tasks";
import type { Beats, ChallengeAnswer, ClueAnswer, FactsAnswer, Frame, JudgeAnswer, Note, Piece, Premise, SolveAnswer, Story, Voice } from "./types";

/** Checks one answer before it is stored. The notes go back to the writer word for word, so they are short and say what to do. */

export interface CheckInput {
  piece: Piece;
  answer: unknown;
  plan: PlannedHunt;
  story: Story;
  placeNames: readonly string[];
  /** The prompt's own instructions and examples, which must not be copied. */
  instructions: string;
}

const must = (rule: string, text: string): Note => ({ level: "must", rule, text });
const should = (rule: string, text: string): Note => ({ level: "should", rule, text });

// ── The quality checker's rules, for one piece ───────────────

/** Plain text that breaks no rule, so that every finding comes from the piece being checked. */
function filler({ answer, facts }: PlannedStop, i: number): StopWriting {
  const base = {
    clue: `The parcel was left near here on lap ${i + 1}, and a gray cat with one white paw watched it happen.`,
    hints: ["Go the way the parcel went.", "Watch for a cat with one white paw."],
    task_title: `Parcel note ${i + 1}`,
    question: "Look at the parcel and say what is wrong with it.",
    challenge_hints: ["Take your time.", "It was written down.", "Read the note once more."],
  };
  if (answer.kind === "open") return base;
  if (answer.kind === "order") {
    const names = ["Red kite", "Blue lantern", "Green kettle", "Yellow boot", "Silver spoon"];
    return { ...base, primer: { title: "A note", text: "These came off the wall." }, labels: Object.fromEntries(answer.events.map((e, k) => [e.factId, names[k]])) };
  }
  const fact = facts.find((f) => f.id === answer.factId)?.text ?? "";
  const primer = { title: "A note", text: fact };
  return answer.kind === "number"
    ? { ...base, primer, unit: "things" }
    : { ...base, primer, correct_answer: fact.split(" ").slice(0, 6).join(" "), wrong_answers: ["Purple umbrella", "Sleepy walrus"] };
}

const FILLER_FRAME: Frame = {
  title: "The Parcel Nobody Signed For",
  description: "A parcel went missing and supper is at six.",
  theme: "A lost parcel",
  narrative: "The parcel has to be back before supper.",
};

/** Notes that keep a hunt from a clean pass; worth another try, not worth blocking on. */
const DOUBTS = new Set(["fact-unverified", "clue-names-place", "hint-names-place", "hint-gives-answer", "safety-text"]);
const CLUE_SCORES = new Set(["clue-length"]);
const CHALLENGE_SCORES = new Set(["reading-level", "story-thread", "final-callback"]);
const FRAME_SCORES = new Set(["generic-title"]);

function rulesBroken(plan: PlannedHunt, writing: HuntWriting, stopIndex: number | null, scores: ReadonlySet<string>): Note[] {
  const filled = fillPlan(plan, writing);
  if (!filled.ok) return filled.errors.map((e) => must("format", e));
  const draft = normalizeHunt(qualityInput(filled.file));
  if (!draft.ok) return draft.errors.map((e) => must("format", e));
  const matters = (f: Finding) =>
    f.stopIndex === stopIndex && (f.severity === "gate" || (f.severity === "info" && DOUBTS.has(f.rule)) || (f.severity === "score" && scores.has(f.rule)));
  return checkHunt(draft.draft).findings.filter(matters).map((f) => ({
    level: f.severity === "gate" ? "must" : "should",
    rule: f.rule,
    text: f.measured === null || f.fix.includes(String(f.measured)) ? f.fix : `${f.fix} (${f.measured})`,
  }));
}

function draftWith(plan: PlannedHunt, story: Story, change: Partial<Frame>, stop?: { index: number; words: Partial<StopWriting> }): HuntWriting {
  return {
    ...(story.frame ?? FILLER_FRAME),
    ...change,
    stops: plan.stops.map((s, i) => (stop?.index === i ? { ...filler(s, i), ...stop.words } : filler(s, i))),
  };
}

// ── Text that any piece may hold ─────────────────────────────

interface Prose {
  text: string;
  titles?: string;
  /** What the writer was given. */
  supplied: string;
}

function gonePlaces(plan: PlannedHunt, text: string): Note[] {
  return plan.doNotMention.filter(({ name }) => containsPhrase(text, name)).map(({ name }) => must("gone-place", `Take out "${name}". It is not there any more.`));
}

function copied(text: string, instructions: string): Note[] {
  const run = sharedRun(text, instructions, COPIED_WORDS);
  return run ? [should("copied", `"${run}" is copied from the instructions. Write your own.`)] : [];
}

function neverSaid(text: string, voice: Voice | null): Note[] {
  const said = voice?.would_never_say.filter((p) => containsPhrase(text, p)) ?? [];
  return said.map((p) => should("out-of-voice", `The narrator would never say "${p}".`));
}

/** A phrase that is funny once is a tic the second time. */
function phraseAgain({ story }: CheckInput, stop: number, target: "clue" | "challenge", text: string): Note[] {
  const others = [
    story.frame?.narrative ?? "",
    ...story.clues.map((c, i) => (c && !(target === "clue" && i === stop - 1) ? clueText(c) : "")),
    ...story.challenges.map((c, i) => (c && !(target === "challenge" && i === stop - 1) ? challengeText(c) : "")),
  ];
  const again = story.voice?.would_say.find((p) => containsPhrase(text, p) && others.some((o) => containsPhrase(o, p)));
  return again ? [should("phrase-again", `"${again}" was already said elsewhere in the hunt. Take it out.`)] : [];
}

/** Habits are looked for in each line alone, so two of them in one answer both get a note. */
function proseNotes({ plan, story, instructions }: CheckInput, { text, titles = "", supplied }: Prose): Note[] {
  const all = `${titles}\n${text}`;
  return [...gonePlaces(plan, all), ...findHabits(all, supplied), ...copied(all, instructions), ...neverSaid(all, story.voice)];
}

const givenFor = (plan: PlannedHunt, story: Story, stop: number): string =>
  [plan.region, storyText(story), placeText(plan.stops[stop - 1]), toldBefore(plan, story, stop)].join("\n");

/** The odd detail and the facts have to come back in the narrator's words. A primer may retell a fact as it is. */
function briefCopied({ oddDetail, facts }: PlannedStop, text: string): Note[] {
  const run = [oddDetail, ...facts.map((f) => f.text)].map((t) => sharedRun(text, t, COPIED_WORDS)).find((r) => r !== null);
  return run ? [should("copied", `"${run}" is the brief's wording. Say it the way the narrator would.`)] : [];
}

// ── Story pieces ─────────────────────────────────────────────

const packText = (plan: PlannedHunt) => [plan.region, ...plan.stops.map(placeText)].join("\n");

function checkPremises(input: CheckInput): Note[] {
  const { premises } = input.answer as { premises: Premise[] };
  const { plan } = input;
  const first = (p: Premise) => p.narrator.toLowerCase().split(/[\s,]+/).slice(0, 2).join(" ");
  const twins = new Set(premises.map(first)).size < premises.length;
  return [
    ...(twins ? [must("same-narrator", "Two premises have the same narrator. Make all three different people.")] : []),
    ...premises.flatMap((p, i) => {
      const at = `Premise ${i + 1}: `;
      // "voice" describes how the narrator talks, and no player reads it.
      const used = plan.stops.filter((s) => overlapCount(p.ending, placeText(s)) >= 1).length;
      return [
        ...(used < 2 ? [should("ending-not-earned", "The ending doesn't use the stops. Build it on odd details from at least two of them.")] : []),
        ...proseNotes(input, { text: [p.narrator, p.wants, p.stakes, p.running_thing, p.ending].join("\n"), supplied: packText(plan) }),
      ].map((n) => ({ ...n, text: at + n.text }));
    }),
  ];
}

const overlapCount = (a: string, b: string): number => {
  const have = new Set(contentStems(b));
  return contentStems(a).filter((s) => have.has(s)).length;
};

function checkVoice(input: CheckInput): Note[] {
  const { samples, habit } = input.answer as Voice;
  return proseNotes(input, { text: [...samples, habit].join("\n"), supplied: [packText(input.plan), storyText(input.story)].join("\n") });
}

/** Beats may count the narrator's own things ("she has rung him forty times"), so only sentences about a place are checked. */
const aboutPlaces = (lines: readonly string[], places: string): string =>
  lines.flatMap(sentences).filter((s) => overlapCount(s, places) >= 2).join("\n");

function checkBeats(input: CheckInput): Note[] {
  const { beats: pairs, planted } = input.answer as Beats;
  const beats = pairs.map(beatText);
  const { plan, story } = input;
  const supplied = [packText(plan), storyText(story)].join("\n");
  return [
    ...plan.stops.flatMap((stop, i) =>
      overlapCount(beats[i], placeText(stop)) >= 1 ? [] : [should("beat-ignores-stop", `Beat ${i + 1} doesn't use anything from stop ${i + 1}. Build it on that stop's odd detail.`)]
    ),
    ...(overlap(planted.thing, beats[planted.stop - 1]) > 0 ? [] : [must("not-planted", `Beat ${planted.stop} has to mention the planted thing ("${planted.thing}").`)]),
    ...(overlap(planted.thing, beats[beats.length - 1]) > 0 ? [] : [must("not-paid-off", `The last beat has to bring back "${planted.thing}".`)]),
    ...gonePlaces(plan, beats.join("\n")),
    ...findNewClaims(aboutPlaces([...beats, planted.payoff], packText(plan)), supplied).filter((n) => n.rule !== "new-detail"),
  ];
}

function checkFrame(input: CheckInput): Note[] {
  const frame = input.answer as Frame;
  const { plan, story } = input;
  const { title, ...rest } = frame;
  const supplied = [plan.region, storyText(story)].join("\n");
  const text = Object.values(rest).join("\n");
  return [
    ...rulesBroken(plan, draftWith(plan, story, frame), null, FRAME_SCORES),
    ...proseNotes(input, { text, titles: title, supplied }),
    ...findNewClaims(text, `${supplied}\n${packText(plan)}`, title),
  ];
}

// ── Stops ────────────────────────────────────────────────────

/** The thing planted early has to be there early, and come back at the end. */
function plantedNotes({ plan, story }: CheckInput, stop: number, text: string): Note[] {
  const planted = story.beats?.planted;
  if (!planted || (stop !== planted.stop && stop !== plan.stops.length) || overlap(planted.thing, text) > 0) return [];
  return [should("planted-thing", stop === planted.stop ? `Mention ${planted.thing} here, in passing. The ending needs it.` : `Bring back ${planted.thing}. That is the ending.`)];
}

/** Each piece is written alone, so each one wants to explain the whole problem again. The first stop may, and so may the ending. */
function backstoryNotes({ plan, story }: CheckInput, stop: number, text: string): Note[] {
  const { premise } = story;
  if (!premise || stop === 1 || stop === plan.stops.length) return [];
  const told = sentences(text).find((s) => overlapCount(s, `${premise.wants} ${premise.stakes}`) > BACKSTORY_WORDS);
  return told ? [should("backstory", `"${told}" tells the player what they already know. Say something new.`)] : [];
}

/** A hint can't send players to what they must keep away from. Words the facts use anyway are left alone. */
function avoidNotes(stop: PlannedStop, hints: readonly string[]): Note[] {
  const given = new Set(contentStems(placeText(stop)));
  const said = new Set(contentStems(hints.join("\n")));
  // "Climbing on the art" is a thing not to do, not a place.
  const sentTo = stop.avoid.filter((a) => !/^\w+ing\b/.test(a)).find((a) => contentStems(a).slice(0, 1).some((w) => said.has(w) && !given.has(w)));
  return sentTo ? [should("keep-away", `Players must keep away from this: ${sentTo}. Take it out of the hints.`)] : [];
}

function checkClue(input: CheckInput, stop: number): Note[] {
  const answer = input.answer as ClueAnswer;
  const { plan, story } = input;
  const planned = plan.stops[stop - 1];
  const text = clueText(answer);
  const supplied = givenFor(plan, story, stop);
  const others = story.clues.flatMap((c, i) => (c && i !== stop - 1 ? [c.clue] : []));
  return [
    ...rulesBroken(plan, draftWith(plan, story, {}, { index: stop - 1, words: answer }), stop - 1, CLUE_SCORES),
    ...proseNotes(input, { text, supplied }),
    ...briefCopied(planned, text),
    ...avoidNotes(planned, answer.hints),
    ...findNewClaims(text, supplied),
    ...phraseAgain(input, stop, "clue", text),
    ...backstoryNotes(input, stop, answer.clue),
    ...findSameness(answer.clue, story.clues.slice(0, stop - 1).flatMap((c) => (c ? [c.clue] : []))),
    ...findRepeats(answer.clue, others, supplied.replace(others.join("\n"), "")),
    // The challenge gets a second chance at this, so it only applies here where nothing else is planned.
    ...(stop === plan.stops.length ? [] : plantedNotes(input, stop, text)),
  ];
}

function primerPasted({ facts }: PlannedStop, { primer }: ChallengeAnswer): Note[] {
  const run = primer && facts.map((f) => sharedRun(primer.text, f.text, PASTED_WORDS)).find((r) => r !== null);
  return run ? [should("pasted-primer", `The primer pastes the fact ("${run}"). Let the narrator tell it.`)] : [];
}

/** A word of the right answer that the clue has used and no wrong answer shares gives it away to anybody who has read the clue. */
function onlyAnswerHasIt(right: string, wrong: readonly string[], clue: ClueAnswer | null): Note[] {
  const told = new Set(contentStems(clue?.clue ?? ""));
  const inWrong = new Set(wrong.flatMap(contentStems));
  const word = contentStems(right).find((w) => told.has(w) && !inWrong.has(w));
  return word ? [should("answer-in-clue", `The clue already used "${word}", and only the right answer has it. Word the answer differently, or use it in a wrong answer too.`)] : [];
}

function optionNotes({ question, correct_answer: right, wrong_answers: wrong }: ChallengeAnswer, clue: ClueAnswer | null): Note[] {
  if (!right || !wrong) return [];
  const longest = Math.max(...wrong.map(wordCount));
  return [
    ...(clue && overlap(right, clueText(clue)) >= HINT_GIVEAWAY_MATCH
      ? [should("answer-in-clue", `The clue already told the player "${right}". Ask about another part of the fact.`)]
      : []),
    ...onlyAnswerHasIt(right, wrong, clue),
    ...(containsPhrase(question, right) ? [must("answer-in-question", "The question gives the right answer away. Take it out.")] : []),
    ...(wordCount(right) > longest * LONGEST_OPTION_RATIO
      ? [should("longest-option", `The right answer (${wordCount(right)} words) is much longer than the wrong ones (${longest} at most). Make them about the same length.`)]
      : []),
  ];
}

function checkChallenge(input: CheckInput, stop: number): Note[] {
  const answer = input.answer as ChallengeAnswer;
  const { plan, story } = input;
  const planned = plan.stops[stop - 1];
  const clue = story.clues[stop - 1];
  const isLast = stop === plan.stops.length;
  const words = [answer.correct_answer, ...(answer.wrong_answers ?? [])].filter(Boolean).join("\n");
  const text = challengeText(answer);
  const supplied = givenFor(plan, story, stop);
  const atStop = `${clue ? clueText(clue) : ""}\n${text}\n${words}`;
  const odd = [planned.oddDetail, ...planned.facts.map((f) => f.text), planned.sight?.text ?? ""].join("\n");
  // Real words from the earlier stops, so that the ending is compared with what players will have read.
  const written = draftWith(plan, story, {}, { index: stop - 1, words: { ...(clue ?? {}), ...answer } });
  const withEarlier = { ...written, stops: written.stops.map((s, i) => (i < stop - 1 ? { ...s, ...(story.clues[i] ?? {}) } : s)) };
  return [
    ...rulesBroken(plan, isLast ? withEarlier : written, stop - 1, CHALLENGE_SCORES),
    ...proseNotes(input, { text, titles: challengeTitles(answer), supplied }),
    ...(answer.primer ? [] : briefCopied(planned, text)),
    ...avoidNotes(planned, answer.challenge_hints),
    ...findNewClaims(text, supplied, challengeTitles(answer)),
    ...phraseAgain(input, stop, "challenge", text),
    ...backstoryNotes(input, stop, [answer.primer?.text ?? "", answer.question].join("\n")),
    ...optionNotes(answer, clue),
    ...primerPasted(planned, answer),
    ...(TASKS[planned.file.type].asks.test(answer.question) ? [] : [should("wrong-task", `The question has to fit the kind of challenge: ${TASKS[planned.file.type].is}.`)]),
    ...findSameOpening(answer.question, [clue?.clue ?? "", ...story.challenges.slice(0, stop - 1).map((c) => c?.question ?? "")]),
    ...(overlapCount(atStop, odd) >= ODD_DETAIL_WORDS ? [] : [should("odd-detail-unused", `Neither the clue nor this challenge uses the odd thing about this stop: ${planned.oddDetail}`)]),
    ...plantedNotes(input, stop, atStop),
    ...(isLast && wordCount(answer.question) > ENDING_WORDS
      ? [should("crowded-ending", `The last question is ${wordCount(answer.question)} words. Keep it under ${ENDING_WORDS}: one thing that just happened, then the task. Let the rest go.`)]
      : []),
  ];
}

function checkFix(input: CheckInput, stop: number): Note[] {
  const { hints } = input.answer as { hints: string[] };
  const clue = input.story.clues[stop - 1]!.clue;
  const clueNotes = (words: ClueAnswer) => checkClue({ ...input, answer: words }, stop);
  // The clue itself isn't being changed, so its old notes are not this answer's fault.
  const old = new Set(clueNotes({ clue, hints: ["Go on.", "Keep looking."] }).map((n) => n.text));
  return clueNotes({ clue, hints }).filter((n) => !old.has(n.text));
}

// ── Readers ──────────────────────────────────────────────────

const flat = (text: string) => text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
const has = (text: string | undefined, line: string) => !!text && flat(text).includes(flat(line));

/** Which piece a quoted line belongs to, or null when the stop doesn't hold it. */
export function findLine(story: Story, stop: number, line: string): "clue" | "challenge" | null {
  const clue = story.clues[stop - 1];
  if (clue && [clue.clue, ...clue.hints].some((t) => has(t, line))) return "clue";
  const challenge = story.challenges[stop - 1];
  return challenge && [challenge.primer?.text, challenge.question, ...challenge.challenge_hints].some((t) => has(t, line)) ? "challenge" : null;
}

function checkFacts({ answer, story }: CheckInput, stop: number): Note[] {
  return (answer as FactsAnswer).claims
    .filter(({ line }) => !findLine(story, stop, line))
    .map(({ line }) => must("not-a-quote", `"${line}" is not in the text. Copy the sentence word for word, or leave it out.`));
}

function checkJudge({ answer, story, piece }: CheckInput): Note[] {
  const { liveliest, flattest, line } = answer as JudgeAnswer;
  return [
    ...(liveliest === flattest ? [must("same-stop", "The liveliest and the flattest stop can't be the same one.")] : []),
    ...(piece.skipStops?.includes(flattest) ? [must("skipped-stop", `Stop ${flattest} was not shown to you. Choose another.`)] : []),
    ...(wordCount(line) < 3 || !has(passage(story, flattest), line)
      ? [must("not-a-quote", `Copy one whole line from stop ${flattest}, word for word. That stop reads: ${passage(story, flattest)}`)]
      : []),
  ];
}

function checkSolve({ answer, placeNames }: CheckInput): Note[] {
  const { place } = answer as SolveAnswer;
  return placeNames.includes(place) ? [] : [must("not-a-choice", `"${place}" is not on the list. Copy one name from it exactly.`)];
}

function notesFor(input: CheckInput): Note[] {
  const { kind, stop = 0, edit } = input.piece;
  switch (kind) {
    case "premises":
      return checkPremises(input);
    case "voice":
      return checkVoice(input);
    case "beats":
      return checkBeats(input);
    case "frame":
      return checkFrame(input);
    case "clue":
      return checkClue(input, stop);
    case "challenge":
      return checkChallenge(input, stop);
    case "facts":
      return checkFacts(input, stop);
    case "rewrite":
    case "correct":
      return edit!.target === "clue" ? checkClue(input, stop) : checkChallenge(input, stop);
    case "fix":
      return checkFix(input, stop);
    case "judge":
      return checkJudge(input);
    case "solve":
    case "recheck":
      return checkSolve(input);
    case "pick":
    case "compare":
      return [];
  }
}

export function checkAnswer(input: CheckInput): Note[] {
  const notes = notesFor(input);
  return notes.filter((n, i) => notes.findIndex((m) => m.text === n.text) === i);
}

/** Every stop against every other, for the report: pieces written side by side couldn't be compared at the time. */
export function wholeHuntNotes(plan: PlannedHunt, story: Story): Array<Note & { stop: number }> {
  const texts = plan.stops.map((_, i) => passage(story, i + 1));
  const known = [storyText(story), ...plan.stops.map(placeText)].join("\n");
  return texts.flatMap((text, i) => findRepeats(text, texts.slice(0, i), known).map((n) => ({ ...n, stop: i + 1 })));
}
