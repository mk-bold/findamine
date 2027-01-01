import { fillPlan, type HuntWriting, type PlannedHunt, type PlannedStop, type StopWriting } from "@/lib/hunts/planner";
import { qualityInput } from "@/lib/hunts/file/plan";
import { checkHunt, normalizeHunt, type Finding } from "@/lib/hunts/quality";
import { containsPhrase, contentStems, overlap, sentences, wordCount } from "@/lib/hunts/quality/text";
import { HINT_GIVEAWAY_MATCH } from "@/lib/hunts/quality/thresholds";
import { findInnerLife, findNewClaims } from "./claims";
import { tellsTruth } from "./cold";
import { findHabits, findRepeats, findSameness, sharedRun } from "./habits";
import { peopleIn } from "./ideas";
import {
  BEAT_WORDS, BRIEF_WORDS, CHOICE_QUESTION_WORDS, CLUE_SENTENCES, COPIED_WORDS, ENDING_WORDS, LAST_BEAT_WORDS, LINE_WORDS, LIVING_MEMORY, LONGEST_OPTION_RATIO, MATCHED_ANSWER, MAX_PEOPLE, ODD_DETAIL_WORDS, PASTED_WORDS, QUESTION_WORDS, SAME_IDEA_WORDS, WORDS_OVER,
} from "./limits";
import { beatText, challengeText, challengeTitles, clueText, findLine, flat, has, optionsOf, passage, placeText, storyText, toldBefore } from "./material";
import { TASKS } from "./tasks";
import type { Beats, ChallengeAnswer, ClueAnswer, FactsAnswer, Frame, JudgeAnswer, Note, Piece, Premise, QuizAnswer, SolveAnswer, Story, Voice } from "./types";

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

/** Habits are looked for in each line alone, so two of them in one answer both get a note. */
function proseNotes({ plan, instructions }: CheckInput, { text, titles = "", supplied }: Prose): Note[] {
  const all = `${titles}\n${text}`;
  return [...gonePlaces(plan, all), ...findHabits(all, supplied), ...copied(all, instructions)];
}

const givenFor = (plan: PlannedHunt, story: Story, stop: number): string =>
  [plan.region, storyText(story), placeText(plan.stops[stop - 1]), toldBefore(plan, story, stop)].join("\n");

/** The odd detail and the facts have to come back in the narrator's words. A primer may retell a fact as it is. */
function briefCopied({ oddDetail, facts }: PlannedStop, text: string): Note[] {
  const run = [oddDetail, ...facts.map((f) => f.text)].map((t) => sharedRun(text, t, BRIEF_WORDS)).find((r) => r !== null);
  return run ? [should("copied", `"${run}" is the brief's wording. Say it the way the narrator would.`)] : [];
}

// ── Story pieces ─────────────────────────────────────────────

const packText = (plan: PlannedHunt) => [plan.region, ...plan.stops.map(placeText)].join("\n");

const overlapCount = (a: string, b: string): number => {
  const have = new Set(contentStems(b));
  return contentStems(a).filter((s) => have.has(s)).length;
};

/** What only ends well offscreen, or can't be done from the pavement with a phone. */
const OUT_OF_REACH = /\b(?:phones?|calls?|picks? up the phone|drives?|climbs?|goes? inside|goes? up|knocks?|digs?|meets? (?:him|her|them))\b/i;
const WRITES = /\b(?:writes?|sends?|signs?|names?|tells?|says?|rules?|decides?|chooses?|answers?|finish(?:es)?)\b/i;

function premiseNotes(p: Premise): Note[] {
  const people = peopleIn(Object.values(p).join("\n"));
  return [
    ...(people.length > MAX_PEOPLE ? [must("too-many-people", `There are ${people.length} named people (${people.join(", ")}). Keep the narrator and one other.`)] : []),
    ...(wordCount(p.line) > LINE_WORDS ? [must("long-line", `"line" is ${wordCount(p.line)} words. Say the whole hunt in ${LINE_WORDS} at most.`)] : []),
    ...(/\byou\b|(?:^|[.,;] )(?:check|follow|walk|test|rule|settle|find|write)\b/i.test(p.line) ? [] : [must("no-job", '"line" doesn\'t say what "you", the player, do.')]),
    ...(OUT_OF_REACH.test(p.last_act) || !WRITES.test(p.last_act)
      ? [must("last-act", '"last_act" has to be something the player writes on their phone while standing there, and that alone settles it.')]
      : []),
  ];
}

function checkPremises(input: CheckInput): Note[] {
  const { premises } = input.answer as { premises: Premise[] };
  return premises.flatMap((p, i) =>
    // No player reads a premise, so how it is written doesn't matter.
    [...premiseNotes(p), ...gonePlaces(input.plan, Object.values(p).join("\n"))].map((n) => ({ ...n, text: `Premise ${i + 1}: ${n.text}` }))
  );
}

function checkVoice(input: CheckInput): Note[] {
  const { samples, habit } = input.answer as Voice;
  const people = peopleIn(samples.join("\n"));
  return [
    ...(people.length > 0 ? [should("sample-names", `Take ${people.join(" and ")} out of the samples. Writers would bring them into the hunt.`)] : []),
    ...proseNotes(input, { text: [...samples, habit].join("\n"), supplied: [packText(input.plan), storyText(input.story)].join("\n") }),
  ];
}

/** Beats may count the story's own things ("she has rung him forty times"), so only sentences about a place are checked. */
const aboutPlaces = (lines: readonly string[], places: string): string =>
  lines.flatMap(sentences).filter((s) => overlapCount(s, places) >= 2).join("\n");

/** Notes that own up to a stop where the player finds out nothing. */
const DECIDES_NOTHING =
  /\b(?:(?:proves?|settles?|shows?|says?|tells? (?:me|us|you|her|him)|fix(?:es)?|establish(?:es)?) (?:nothing|little)|(?:does|do|did)(?:n't| not) (?:show|prove|say|settle|tell|fix)|only fact here|nothing (?:yet )?(?:says|shows|proves)|(?:still|stays?|remains?) (?:open|unsettled|unproven|unclear|uncertain)|can(?:'t|not) be checked|neither here nor there|stands for now)\b/i;

/** What is odd or true at a stop, without the walk there. */
const truthAt = ({ oddDetail, facts, sight }: PlannedStop): string => [oddDetail, ...facts.map((f) => f.text), sight?.text ?? ""].join("\n");

/** "The watch" will do for "a wristwatch". */
function mentions(text: string, object: string): boolean {
  const said = contentStems(text);
  return contentStems(object).some((o) => said.some((s) => s === o || (s.length >= 4 && o.endsWith(s))));
}

/** "He left the wallet by the model", but not "he left the bakery". */
function leavesBehind(said: string, object: string): boolean {
  const after = said.match(/\b(?:left|leaves|dropped|lost|hid|sold|gave)\b((?:\W+\w+){1,5})/i);
  return after !== null && mentions(after[1], object);
}

function checkBeats(input: CheckInput): Note[] {
  const { beats } = input.answer as Beats;
  const { plan, story } = input;
  const { premise } = story;
  const all = beats.map(beatText).join("\n");
  const allowed = peopleIn(premise ? Object.values(premise).join("\n") : "");
  const strangers = peopleIn(all).filter((n) => !allowed.includes(n));
  const last = beats[beats.length - 1];
  return [
    ...(premise && overlapCount(beatText(last), premise.truth) < ODD_DETAIL_WORDS
      ? [should("truth-missing", `The last stop has to bring out what really happened: ${premise.truth}`)]
      : []),
    ...(strangers.length > 0 ? [must("too-many-people", `${strangers.join(" and ")} is not in this story. Use only ${allowed.join(" and ")}.`)] : []),
    ...beats.flatMap(({ said, shows, so }, i) => {
      const stop = plan.stops[i];
      const next = plan.stops[i + 1];
      const n = i + 1;
      return [
        ...(premise && !mentions(said, premise.object)
          ? [must("only-trivia", `Stop ${n}: "${said}" says nothing about ${premise.object}. Say what somebody claims they DID with it here, such that the fact proves them right or wrong.`)]
          : []),
        ...(premise && !/\bletter\b/i.test(premise.line) && (said.match(/\b1[5-9]\d\d\b/g) ?? []).some((year) => Number(year) < LIVING_MEMORY)
          ? [should("before-their-time", `Stop ${n}: nobody in this story was alive then. Say what they claim they did in their own lifetime.`)]
          : []),
        ...(next && premise && leavesBehind(said, premise.object)
          ? [should("left-behind", `Stop ${n}: left here, ${premise.object} can't be with them at stop ${n + 1}. Let them keep it, and do something else with it.`)]
          : []),
        ...(DECIDES_NOTHING.test(shows.replace(/[’‘]/g, "'"))
          ? [should("decides-nothing", `Stop ${n}: the player finds out nothing here. Keep the fact and change what is claimed, so that the fact proves the claim true or false.`)]
          : []),
        ...(overlapCount(shows, truthAt(stop)) >= ODD_DETAIL_WORDS ? [] : [should("beat-ignores-stop", `Stop ${n}: "shows" doesn't follow from the odd thing there: ${stop.oddDetail}`)]),
        ...(next && overlapCount(so, truthAt(next)) < 1 ? [should("no-link", `Stop ${n}: "so" doesn't say what stop ${n + 1} can show them. What is odd there: ${next.oddDetail}`)] : []),
        ...(next || WRITES.test(so) ? [] : [must("last-act", `Stop ${n}: "so" has to say what the player writes, and what that settles.`)]),
        ...[said, shows, so].filter((t) => wordCount(t) > (next ? BEAT_WORDS : LAST_BEAT_WORDS)).map((t) => should("long-beat", `Stop ${n}: ${wordCount(t)} words is too long: "${t}" Keep it to ${next ? BEAT_WORDS : LAST_BEAT_WORDS}.`)),
      ];
    }),
    ...gonePlaces(plan, all),
    ...findInnerLife(all, packText(plan), allowed),
    ...findNewClaims(aboutPlaces(beats.map((b) => b.shows), packText(plan)), [packText(plan), storyText(story), ...beats.map((b) => b.said)].join("\n")).filter((n) => n.rule !== "new-detail"),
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
    ...(story.premise && overlap(story.premise.line, frame.description) < 0.4 ? [should("unclear-job", `The description has to say all of this in plain words: ${story.premise.line}`)] : []),
    ...proseNotes(input, { text, titles: title, supplied }),
    ...findNewClaims(text, `${supplied}\n${packText(plan)}`, title),
  ];
}

// ── Stops ────────────────────────────────────────────────────

/** Nobody is sent to what they must keep away from. Words the facts use anyway are left alone. */
function avoidNotes(stop: PlannedStop, directions: readonly string[], rest: string): Note[] {
  const given = new Set(contentStems(placeText(stop)));
  // "Climbing on the art" is a thing not to do and "game days" is a time. Neither is a place.
  const places = stop.avoid.filter((a) => !/^\w+ing\b|\b(?:days?|nights?|mornings?|afternoons?|evenings?|hours|weekends?)\b/i.test(a));
  const named = (text: string) => {
    const said = new Set(contentStems(text));
    return places.find((a) => contentStems(a).slice(0, 1).some((w) => said.has(w) && !given.has(w)));
  };
  const sentTo = named(directions.join("\n"));
  if (sentTo) return [must("keep-away", `Players must keep away from this: ${sentTo}. Take it out of the hints.`)];
  const mentioned = named(rest);
  return mentioned ? [should("keep-away", `Players must keep away from this: ${mentioned}. Leave it out.`)] : [];
}

/** A narrator says "I". A small model with the story sheet in front of it talks about them instead. */
function notFirstPerson({ premise }: Story, text: string): Note[] {
  const [name] = premise ? peopleIn(premise.narrator) : [];
  // "Write Luz's reply" is a fair way to tell the player whose words they are writing.
  const rest = text.replace(/\b\w+['’]s (?:reply|answer|message|letter|ruling)\b/g, "");
  return name && peopleIn(rest).includes(name) ? [should("third-person", `You are ${name}. Say "I" and "me", not "${name}".`)] : [];
}

/** The real people at this stop keep their feelings to themselves. */
const innerLife = (plan: PlannedHunt, story: Story, stop: number, text: string): Note[] =>
  findInnerLife(text, placeText(plan.stops[stop - 1]), peopleIn(story.premise ? Object.values(story.premise).join("\n") : ""));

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
    ...avoidNotes(planned, answer.hints, answer.clue),
    ...innerLife(plan, story, stop, text),
    ...notFirstPerson(story, text),
    ...findNewClaims(text, supplied),
    ...(sentences(answer.clue).length > CLUE_SENTENCES ? [should("long-clue", `The clue has ${sentences(answer.clue).length} sentences. Keep ${CLUE_SENTENCES} at most: where things stand, the pointer, one aside.`)] : []),
    ...findSameness(answer.clue, story.clues.slice(0, stop - 1).flatMap((c) => (c ? [c.clue] : []))),
    ...findRepeats(answer.clue, others, supplied.replace(others.join("\n"), "")),
  ];
}

function primerPasted({ facts }: PlannedStop, { primer }: ChallengeAnswer): Note[] {
  const run = primer && facts.map((f) => sharedRun(primer.text, f.text, PASTED_WORDS)).find((r) => r !== null);
  return run ? [should("pasted-primer", `The primer pastes the fact ("${run}"). Let the narrator tell it.`)] : [];
}

/** A word of the right answer that the clue has used and no wrong answer shares gives it away to anybody who has read the clue. */
function onlyAnswerHasIt(question: string, right: string, wrong: readonly string[], clue: ClueAnswer | null): Note[] {
  const told = new Set(contentStems(clue?.clue ?? ""));
  // What the question says too gives nothing away: everybody reads that.
  const inWrong = new Set([question, ...wrong].flatMap(contentStems));
  const word = contentStems(right).find((w) => told.has(w) && !inWrong.has(w));
  return word ? [should("answer-in-clue", `The clue already used "${word}", and only the right answer has it. Word the answer differently, or use it in a wrong answer too.`)] : [];
}

function optionNotes({ question, primer, correct_answer: right, wrong_answers: wrong }: ChallengeAnswer, clue: ClueAnswer | null): Note[] {
  if (!right || !wrong || !primer) return [];
  const longest = Math.max(...wrong.map(wordCount));
  const read = contentStems(`${primer.text}\n${question}`);
  const strays = wrong.filter((w) => !contentStems(w).some((s) => read.includes(s)));
  const lifted = containsPhrase(primer.text, right) || overlap(right, primer.text) >= MATCHED_ANSWER;
  return [
    ...(clue && overlap(right, clueText(clue)) >= HINT_GIVEAWAY_MATCH
      ? [should("answer-in-clue", `The clue already told the player "${right}". Ask about another part of the fact.`)]
      : []),
    ...onlyAnswerHasIt(question, right, wrong, clue),
    ...(lifted ? [should("matched-words", `"${right}" is lifted from the primer, so nobody has to think. Ask what the fact shows about the story, and say the answer in other words.`)] : []),
    ...(strays.length > 0 ? [should("not-tempting", `"${strays.join('" and "')}" has nothing to do with the primer, so nobody would pick it. Build it on something the primer mentions and somebody might misread.`)] : []),
    ...(containsPhrase(question, right) ? [must("answer-in-question", "The question gives the right answer away. Take it out.")] : []),
    ...(wordCount(right) > longest * LONGEST_OPTION_RATIO
      ? [should("longest-option", `The right answer (${wordCount(right)} words) is much longer than the wrong ones (${longest} at most). Make them about the same length.`)]
      : []),
  ];
}

const DOES = /\b(?:look|read|find|stand|count|put|type|walk|choose|pick|work out)\b/i;

/** The task comes first and the talk after it. A multiple-choice question is one question, and its talk is in the primer. */
function taskNotes({ file, answer }: PlannedStop, { question }: ChallengeAnswer, limit: number): Note[] {
  const { asks, is } = TASKS[file.type];
  const first = sentences(question)[0] ?? "";
  return [
    ...(asks.test(question) ? [] : [should("wrong-task", `The question has to fit the kind of challenge: ${is}.`)]),
    ...(file.type === "multiple_choice" || asks.test(first) || DOES.test(first) ? [] : [should("task-first", `Start the question with what to do. "${first}" comes after that.`)]),
    ...(answer.kind === "words" && wordCount(question) > CHOICE_QUESTION_WORDS
      ? [should("worked-out", "The question does the thinking for the player. Ask in one short sentence about what somebody claims, and leave the fact in the primer.")]
      : []),
    ...(wordCount(question) > limit * WORDS_OVER ? [should("long-question", `The question is ${wordCount(question)} words. Keep it under ${limit}: the task, then what it shows. Let the rest go.`)] : []),
  ];
}

/** What the real fact adds to what was claimed has to reach the player, or the stop changed nothing. */
function findingNotes({ beats }: Story, stop: number, atStop: string): Note[] {
  const beat = beats?.beats[stop - 1];
  if (!beat) return [];
  const claimed = new Set(contentStems(beat.said));
  const finding = new Set(contentStems(beat.shows).filter((w) => !claimed.has(w)));
  const told = new Set(contentStems(atStop).filter((w) => finding.has(w)));
  return told.size >= Math.min(SAME_IDEA_WORDS, finding.size) ? [] : [should("finding-missing", `The player has to know this when they leave, so say it plainly after the task: ${beat.shows}`)];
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
  // An answer that takes a step of thought isn't in the primer word for word. A reader tries the question instead (quiz-N).
  const isInference = (n: Note) => planned.answer.kind === "words" && n.rule === "fact-unverified";
  const withEarlier = { ...written, stops: written.stops.map((s, i) => (i < stop - 1 ? { ...s, ...(story.clues[i] ?? {}) } : s)) };
  return [
    ...rulesBroken(plan, isLast ? withEarlier : written, stop - 1, CHALLENGE_SCORES).filter((n) => !isInference(n)),
    ...proseNotes(input, { text, titles: challengeTitles(answer), supplied }),
    ...(answer.primer ? [] : briefCopied(planned, text)),
    ...avoidNotes(planned, answer.challenge_hints, `${answer.primer?.text ?? ""}\n${answer.question}`),
    ...innerLife(plan, story, stop, text),
    ...notFirstPerson(story, text),
    ...findNewClaims(text, supplied, challengeTitles(answer)),
    ...optionNotes(answer, clue),
    ...primerPasted(planned, answer),
    // In a multiple-choice question the finding is the answer.
    ...(planned.answer.kind === "words" ? [] : findingNotes(story, stop, `${answer.primer?.text ?? ""}\n${answer.question}`)),
    ...(isLast && story.premise && !tellsTruth(story.premise, answer.question)
      ? [should("truth-missing", `The question never says what really happened, so the player can't end the story. Say it: ${story.premise.truth}`)]
      : []),
    ...taskNotes(planned, answer, isLast ? ENDING_WORDS : QUESTION_WORDS),
    ...(overlapCount(atStop, odd) >= ODD_DETAIL_WORDS ? [] : [should("odd-detail-unused", `Neither the clue nor this challenge uses the odd thing about this stop: ${planned.oddDetail}`)]),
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

function checkFacts({ answer, story }: CheckInput, stop: number): Note[] {
  return (answer as FactsAnswer).claims
    .filter(({ line }) => !findLine(story, stop, line))
    .map(({ line }) => must("not-a-quote", `"${line}" is not in the text. Copy the sentence word for word, or leave it out.`));
}

function checkJudge({ answer, story }: CheckInput): Note[] {
  const { liveliest, flattest, line } = answer as JudgeAnswer;
  return [
    ...(liveliest === flattest ? [must("same-stop", "The liveliest and the flattest stop can't be the same one.")] : []),
    ...(wordCount(line) < 3 || !has(passage(story, flattest), line)
      ? [must("not-a-quote", `Copy one whole line from stop ${flattest}, word for word. That stop reads: ${passage(story, flattest)}`)]
      : []),
  ];
}

function checkQuiz({ answer, plan, story }: CheckInput, stop: number): Note[] {
  const { pick, also_right: others } = answer as QuizAnswer;
  const planned = plan.stops[stop - 1];
  if (planned.answer.kind !== "words") return [];
  const options = optionsOf(planned, story.challenges[stop - 1]!).map(flat);
  return [pick, ...others].filter((o) => !options.includes(flat(o))).map((o) => must("not-a-choice", `"${o}" is not one of the answers. Copy one exactly.`));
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
    case "quiz":
      return checkQuiz(input, stop);
    case "rewrite":
    case "correct":
    case "recast":
      return edit!.target === "frame" ? checkFrame(input) : edit!.target === "clue" ? checkClue(input, stop) : checkChallenge(input, stop);
    case "fix":
      return checkFix(input, stop);
    case "judge":
      return checkJudge(input);
    case "solve":
    case "recheck":
      return checkSolve(input);
    case "pick":
    case "compare":
    case "outline":
    case "cold":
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
