import { gradeAnswer } from "@/app/api/v1/play/_lib/grading";
import { checkText } from "@/lib/hunts/text-filter";
import { MAX_STOP_RADIUS_M, MIN_STOP_RADIUS_M } from "@/lib/play/arrival-check";
import { flagsMissingNote } from "@/lib/safety/hazards";
import { numbersIn, numericAnswer } from "./numbers";
import { checkFact, checkOrder, type FactCheck } from "./facts";
import { placeMatcher } from "./place-names";
import { findUnsafeText, schoolPlace } from "./safety-text";
import { containsPhrase, contentStems, overlap, wordCount } from "./text";
import { CLUE_HINT_COUNT, HINT_GIVEAWAY_MATCH, HINT_NUMBER_MIN, NAMESAKE_HINT_INDEX, MAX_TEXT_KEY_WORDS, UNTRIED_CHALLENGE_TYPES } from "./thresholds";
import type { ChallengeDraft, Finding, HuntDraft, PrimerDraft, Severity, StopDraft } from "./types";

/**
 * Must-pass rules. A gate fires only when code has established a problem. When
 * code merely has a doubt it returns "info", and judge.ts turns the ones that
 * matter into a question, which makes the hunt "needs review".
 */

function finding(
  rule: string,
  stopIndex: number | null,
  measured: Finding["measured"],
  fix: string,
  severity: Severity = "gate"
): Finding {
  return { rule, severity, stopIndex, measured, fix };
}

/** Types answered with a photo, drawing or recording: nothing a text key could match. */
const NEVER_KEYED: ReadonlySet<string> = new Set(["photo_observation", "sketch_draw", "audio_response"]);

// ── Required fields, pin ─────────────────────────────────────

function missing(fields: ReadonlyArray<[label: string, value: unknown]>): string[] {
  return fields.filter(([, value]) => value === null || value === "").map(([label]) => label);
}

function requiredFields(hunt: HuntDraft): Finding[] {
  const report = (names: string[], stopIndex: number | null) =>
    names.map((name) => finding("required-field", stopIndex, name, `Fill in ${name}; it is empty.`));
  const stops = hunt.stops.flatMap((stop, i) =>
    report(
      missing([
        ["the place", stop.place],
        ["the clue", stop.clue],
        ["the challenge title", stop.challenge.title],
        ["the challenge type", stop.challenge.type],
        ["the challenge question", stop.challenge.question],
      ]),
      i
    )
  );
  const top = missing([
    ["the title", hunt.title],
    ["the description", hunt.description],
    ["the audience", hunt.audience],
  ]);
  return [...report(hunt.stops.length === 0 ? [...top, "the list of stops"] : top, null), ...stops];
}

export function hasValidPin(stop: StopDraft): stop is StopDraft & { lat: number; lng: number } {
  const { lat, lng } = stop;
  return lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}

function pin(stop: StopDraft, i: number): Finding[] {
  const found: Finding[] = [];
  if (!hasValidPin(stop)) {
    found.push(
      finding("valid-pin", i, `${stop.lat}, ${stop.lng}`, "Set lat between -90 and 90 and lng between -180 and 180 for the real place.")
    );
  }
  if (stop.radius === null || stop.radius < MIN_STOP_RADIUS_M || stop.radius > MAX_STOP_RADIUS_M) {
    found.push(
      finding("valid-radius", i, stop.radius, `Set the radius between ${MIN_STOP_RADIUS_M} and ${MAX_STOP_RADIUS_M} metres.`)
    );
  }
  return found;
}

// ── Safety and language ──────────────────────────────────────

function safetyNote(stop: StopDraft, i: number): Finding[] {
  const unexplained = flagsMissingNote(stop.hazardFlags, stop.safety);
  if (unexplained.length > 0) {
    const flags = unexplained.join(", ");
    return [finding("safety-note", i, flags, `Write a safety note telling players what to watch for (${flags}).`)];
  }
  if (stop.locType === "water" && !stop.safety && !stop.hazardFlags.includes("near_water")) {
    return [
      finding("hazard-flag-suggested", i, "water", "This is a water stop: add the near_water flag and a safety note if players stand near the edge.", "info"),
    ];
  }
  return [];
}

function safetyText(text: string, where: string, i: number | null): Finding[] {
  return findUnsafeText(text).map((hit) =>
    finding("safety-text", i, `${where}: "${hit.matched}"`, hit.fix, hit.certain ? "gate" : "info")
  );
}

/** Text that tells players what to do. Primers and safety notes are left out: they describe and warn. */
function instructions(stop: StopDraft): Array<[where: string, text: string]> {
  return [
    ["clue", stop.clue],
    ...stop.hints.map((h, k): [string, string] => [`clue hint ${k + 1}`, h]),
    ["challenge", stop.challenge.question],
    ...stop.challenge.hints.map((h, k): [string, string] => [`challenge hint ${k + 1}`, h]),
  ];
}

function schoolGrounds(place: string, i: number): Finding[] {
  const school = schoolPlace(place);
  if (!school) return [];
  const fix = "Choose another place if this is a working school or daycare; a hunt may not send players to one.";
  return [finding("safety-text", i, `place: "${place}"`, fix, school === "certain" ? "gate" : "info")];
}

function safeToDo(hunt: HuntDraft): Finding[] {
  return [
    ...safetyText(hunt.description, "description", null),
    ...safetyText(hunt.narrative, "story", null),
    ...hunt.stops.flatMap((stop, i) => [
      ...instructions(stop).flatMap(([where, text]) => safetyText(text, where, i)),
      ...schoolGrounds(stop.place, i),
    ]),
  ];
}

function cleanLanguage(hunt: HuntDraft): Finding[] {
  const check = (where: string, text: string, i: number | null) => {
    const { flagged, category } = checkText(text);
    return flagged
      ? [finding("language-filter", i, `${where} (${category})`, `Rewrite ${where} without the blocked language.`)]
      : [];
  };
  return [
    ...check("the title", hunt.title, null),
    ...check("the description", hunt.description, null),
    ...check("the theme", hunt.theme, null),
    ...check("the story", hunt.narrative, null),
    ...hunt.stops.flatMap((stop, i) => {
      const { challenge, primer } = stop;
      const reading = stop.readingQuestions.flatMap((q) => [q.question, ...q.options]);
      return [
        ...check("the clue", stop.clue, i),
        ...check("the hints", stop.hints.join("\n"), i),
        ...check("the primer", [primer?.title, primer?.text, ...(primer?.items ?? [])].join("\n"), i),
        ...check(
          "the challenge",
          [challenge.title, challenge.question, ...challenge.options, ...challenge.items, ...challenge.hints].join("\n"),
          i
        ),
        ...check("the reading check", reading.join("\n"), i),
        ...check("the place or safety note", `${stop.place}\n${stop.safety}`, i),
      ];
    }),
  ];
}

// ── One correct answer, graded by the app's own grader ───────

function repeated(values: readonly string[]): string | null {
  const keys = values.map((v) => v.toLowerCase().trim());
  const at = keys.findIndex((k, i) => keys.indexOf(k) !== i);
  return at >= 0 ? values[at] : null;
}

/** `matches` says which options count as right: the app's grader for a challenge, an exact match for a reading check. */
function optionsProblem(
  options: readonly string[],
  answer: string,
  matches: (option: string) => boolean
): [measured: string, fix: string] | null {
  if (options.length < 2) return [`${options.length} options`, "Give at least two answer options."];
  if (options.some((o) => !o)) return ["blank option", "Fill in or remove the blank answer option."];
  const twice = repeated(options);
  if (twice !== null) return [twice, `Change one of the two "${twice}" options so every option is different.`];
  if (!answer) return ["no answer", "Set correct_answer to one of the options; without it any choice is marked right."];
  const accepted = options.filter(matches);
  if (accepted.length === 0) return [answer, `Make correct_answer match one of the options exactly; "${answer}" is not among them.`];
  return accepted.length === 1
    ? null
    : [accepted.join(" / "), `Change the options so only one is accepted; the app marks all of these right: ${accepted.join(", ")}.`];
}

function orderingProblem({ items, correctOrder, raw }: ChallengeDraft): [measured: string, fix: string] | null {
  if (items.length < 2) return [`${items.length} items`, "Give at least three items to put in order."];
  const twice = repeated(items);
  if (twice !== null) return [twice, `Change one of the two "${twice}" items so every item is different.`];
  const same = [...items].sort().join("\n") === [...correctOrder].sort().join("\n");
  if (!same) return [`${correctOrder.length} in correct_order`, "Make correct_order hold exactly the same items, each once."];
  // The play screen submits the items joined by commas.
  const right = gradeAnswer({ content: raw }, correctOrder.join(","));
  const wrong = gradeAnswer({ content: raw }, [...correctOrder].reverse().join(","));
  return right.isCorrect && !right.openEnded && !wrong.isCorrect
    ? null
    : ["not gradeable", "Reword the items; the app's grader cannot tell the right order from the wrong one."];
}

function keyProblem({ type, correctAnswer, raw }: ChallengeDraft): [measured: string, fix: string] | null {
  if (correctAnswer === null) return null;
  if (type !== null && NEVER_KEYED.has(type)) {
    return [correctAnswer, `Remove correct_answer; a ${type} answer can never match it, so every player would be marked wrong.`];
  }
  if (type === "numeric_entry" && !Number.isFinite(Number(correctAnswer))) {
    return [correctAnswer, "Make correct_answer a plain number; the answer box only accepts digits."];
  }
  return gradeAnswer({ content: raw }, correctAnswer).isCorrect
    ? null
    : [correctAnswer, "Rewrite correct_answer; the app's grader does not accept it as right."];
}

function challengeProblem(challenge: ChallengeDraft): [measured: string, fix: string] | null {
  const { type, options, correctAnswer, raw } = challenge;
  if (type === "multiple_choice") {
    return optionsProblem(options, correctAnswer ?? "", (o) => gradeAnswer({ content: raw }, o).isCorrect);
  }
  return type === "sorting_ordering" ? orderingProblem(challenge) : keyProblem(challenge);
}

function oneAnswer(stop: StopDraft, i: number): Finding[] {
  const problems = [
    { from: "", problem: challengeProblem(stop.challenge) },
    ...stop.readingQuestions.map((q) => ({
      from: "reading check: ",
      problem: optionsProblem(q.options, q.correctAnswer, (o) => o === q.correctAnswer),
    })),
  ];
  return [
    ...problems.flatMap(({ from, problem }) => (problem ? [finding("one-answer", i, from + problem[0], problem[1])] : [])),
    ...answerNotes(stop.challenge, i),
  ];
}

const PICKED_OR_NUMERIC: ReadonlySet<string> = new Set(["multiple_choice", "sorting_ordering", "numeric_entry"]);

/** Things about the answer worth knowing that don't make it wrong. */
function answerNotes(challenge: ChallengeDraft, i: number): Finding[] {
  const found: Finding[] = [];
  if (challenge.type === "sorting_ordering" && challenge.items.some((item) => item.includes(","))) {
    found.push(
      finding("ordering-commas", i, null, "Remove commas from the items; the play screen splits a saved order at commas.", "info")
    );
  }
  const { type, correctAnswer: key } = challenge;
  const typed = type !== null && !PICKED_OR_NUMERIC.has(type) && !NEVER_KEYED.has(type);
  if (typed && key !== null && wordCount(key) > MAX_TEXT_KEY_WORDS) {
    found.push(
      finding("typed-key-long", i, key, `Shorten correct_answer to ${MAX_TEXT_KEY_WORDS} words or fewer, or use multiple choice; typed answers must match it exactly.`, "info")
    );
  }
  if (challenge.type === "numeric_entry" && challenge.correctAnswer === null) {
    found.push(
      finding("open-number", i, "no key", "Add correct_answer if this number has one right value; as it stands any number is accepted.", "info")
    );
  }
  return found;
}

// ── Hints ────────────────────────────────────────────────────

export function stopPlaceMatcher(hunt: HuntDraft, stop: StopDraft) {
  return placeMatcher(stop.place, stop.aliases, { huntTitle: hunt.title, region: hunt.region });
}

function clueHints(hunt: HuntDraft, stop: StopDraft, i: number): Finding[] {
  const found: Finding[] = [];
  const count = stop.hints.filter(Boolean).length;
  if (count !== CLUE_HINT_COUNT || stop.hints.length !== CLUE_HINT_COUNT) {
    found.push(
      finding("clue-hint-count", i, count, `Write exactly ${CLUE_HINT_COUNT} clue hints, from a nudge to the plain answer.`)
    );
  }
  const place = stopPlaceMatcher(hunt, stop);
  const inClue = place.find(stop.clue);
  if (inClue) {
    const { matched, certain } = inClue;
    const fix = `Take "${matched}" out of the clue and describe the place instead.`;
    found.push(finding("clue-names-place", i, matched, fix, certain ? "gate" : "info"));
  }
  stop.hints.slice(0, -1).forEach((hint, k) => {
    const allowNamesake = k === NAMESAKE_HINT_INDEX;
    const named = place.find(hint, { allowNamesake });
    if (!named) return;
    const { matched, certain } = named;
    const exception = allowNamesake ? ", though this one may say who it is named for" : "";
    const fix = `Take "${matched}" out of clue hint ${k + 1}; only the last hint may name the place${exception}.`;
    found.push(finding("hint-names-place", i, `hint ${k + 1}: ${matched}`, fix, certain ? "gate" : "info"));
  });
  const inPrimer = stop.primer && place.find([stop.primer.title, stop.primer.text, ...stop.primer.items].join("\n"));
  if (inPrimer) {
    const { matched } = inPrimer;
    const fix = `Players read the primer before the clue. Take "${matched}" out of it, unless this hunt shows the stop on a map (easy).`;
    found.push(finding("primer-names-place", i, matched, fix, "info"));
  }
  return found;
}

type Giveaway = "certain" | "unsure" | null;

function givesAway(hint: string, { type, question, correctAnswer, correctOrder }: ChallengeDraft): Giveaway {
  if (type === "sorting_ordering") {
    const at = correctOrder.map((item) => hint.toLowerCase().indexOf(item.toLowerCase()));
    return at.length > 1 && at.every((pos, k) => pos >= 0 && (k === 0 || pos > at[k - 1])) ? "certain" : null;
  }
  if (correctAnswer === null) return null;
  const target = numericAnswer(correctAnswer);
  if (target !== null) {
    // A number the question already gave is no secret.
    if (!numbersIn(hint).includes(target) || numbersIn(question).includes(target)) return null;
    return target >= HINT_NUMBER_MIN ? "certain" : "unsure";
  }
  if (containsPhrase(hint, correctAnswer)) return "certain";
  return contentStems(correctAnswer).length >= 2 && overlap(correctAnswer, hint) >= HINT_GIVEAWAY_MATCH ? "unsure" : null;
}

function challengeHints(stop: StopDraft, i: number): Finding[] {
  return stop.challenge.hints.slice(0, -1).flatMap((hint, k) => {
    const giveaway = givesAway(hint, stop.challenge);
    if (!giveaway) return [];
    const fix = `Rewrite challenge hint ${k + 1} so it points to the method, not the answer; only the last hint may give it.`;
    return [finding("hint-gives-answer", i, `challenge hint ${k + 1}`, fix, giveaway === "certain" ? "gate" : "info")];
  });
}

// ── Facts ────────────────────────────────────────────────────

function factFinding(check: FactCheck, i: number, what: string): Finding[] {
  switch (check.kind) {
    case "stated":
      return [];
    case "computed":
      return [finding("fact-computed", i, check.how, `Confirm that ${check.how} is the sum the ${what} means.`, "info")];
    case "unverified":
      return [
        finding("fact-unverified", i, check.why, `State the ${what}'s answer in this stop's primer in the same words, or have someone confirm it.`, "info"),
      ];
    case "on-site":
      return [
        finding("fact-on-site", i, check.answer, `Confirm the ${what}'s answer at the place. Listing the visit as a fact source records it, but a reader still has to agree.`, "info"),
      ];
    case "unsupported":
      return [
        finding("fact-unsupported", i, check.why, `Add the fact behind the ${what} to this stop's primer, or add a fact source.`),
      ];
    case "contradicted":
      return [finding("fact-contradicted", i, check.why, `Correct the order of the ${what}, or the primer; they disagree.`)];
  }
}

/** A listed source is something to answer from, but code does not open it, so a reader has to. */
function withSource(check: FactCheck, stop: StopDraft): FactCheck {
  return check.kind === "unsupported" && stop.factSources.length > 0
    ? { kind: "unverified", why: "only the listed source backs it, and code does not open sources" }
    : check;
}

function facts(stop: StopDraft, primers: readonly PrimerDraft[], i: number): Finding[] {
  const report = (check: FactCheck, what: string) => factFinding(withSource(check, stop), i, what);
  const { type, question, options, correctAnswer, correctOrder } = stop.challenge;
  const reading = stop.readingQuestions
    .filter((q) => q.correctAnswer)
    .flatMap((q) => report(checkFact({ question: q.question, options: q.options, answer: q.correctAnswer }, primers, stop.primer), "reading check"));
  if (type === "sorting_ordering") {
    return correctOrder.length > 0 ? [...reading, ...report(checkOrder(question, correctOrder, primers), "challenge")] : reading;
  }
  if (correctAnswer === null) return reading;
  return [...reading, ...report(checkFact({ question, options, answer: correctAnswer }, primers, stop.primer), "challenge")];
}

function triedType(stop: StopDraft, i: number): Finding[] {
  const { type } = stop.challenge;
  return type !== null && UNTRIED_CHALLENGE_TYPES.includes(type)
    ? [finding("untried-challenge", i, type, `Replace the ${type} challenge with a type real players have used, such as photo_observation or short_text.`)]
    : [];
}

export function checkGates(hunt: HuntDraft): Finding[] {
  return [
    ...requiredFields(hunt),
    ...cleanLanguage(hunt),
    ...safeToDo(hunt),
    ...hunt.stops.flatMap((stop, i) => {
      // Shuffled players may not have seen earlier stops, so only this stop's primer counts.
      const seen = (hunt.shuffled ? [stop] : hunt.stops.slice(0, i + 1)).flatMap((s) => (s.primer ? [s.primer] : []));
      return [
        ...pin(stop, i),
        ...safetyNote(stop, i),
        ...triedType(stop, i),
        ...oneAnswer(stop, i),
        ...clueHints(hunt, stop, i),
        ...challengeHints(stop, i),
        ...facts(stop, seen, i),
      ];
    }),
  ];
}
