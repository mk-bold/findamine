import { gradeAnswer } from "@/app/api/v1/play/_lib/grading";
import { checkText } from "@/lib/hunts/text-filter";
import { MAX_STOP_RADIUS_M, MIN_STOP_RADIUS_M } from "@/lib/play/arrival-check";
import { flagsMissingNote } from "@/lib/safety/hazards";
import { checkFact, checkOrder, type FactCheck } from "./facts";
import { placeMatcher } from "./place-names";
import { findUnsafeText, isSchoolPlace } from "./safety-text";
import { containsPhrase, contentStems, overlap, wordCount } from "./text";
import { CLUE_HINT_COUNT, HINT_GIVEAWAY_MATCH, MAX_TEXT_KEY_WORDS, UNTRIED_CHALLENGE_TYPES } from "./thresholds";
import type { ChallengeDraft, Finding, HuntDraft, PrimerDraft, Severity, StopDraft } from "./types";

/** Must-pass rules. A few also return "info" findings: things worth knowing that don't fail the hunt. */

function finding(
  rule: string,
  stopIndex: number | null,
  measured: Finding["measured"],
  fix: string,
  severity: Severity = "gate"
): Finding {
  return { rule, severity, stopIndex, measured, fix };
}

/** Types whose answer is a photo, drawing, recording or free writing: nothing a key could match. */
const NEVER_KEYED: ReadonlySet<string> = new Set([
  "photo_observation",
  "sketch_draw",
  "audio_response",
  "creative_writing",
  "data_collection",
  "team_debate",
]);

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

function safeToDo(hunt: HuntDraft): Finding[] {
  return [
    ...safetyText(hunt.description, "description", null),
    ...safetyText(hunt.narrative, "story", null),
    ...hunt.stops.flatMap((stop, i) => [
      ...instructions(stop).flatMap(([where, text]) => safetyText(text, where, i)),
      ...(isSchoolPlace(stop.place)
        ? [finding("safety-text", i, stop.place, "Choose another place; a hunt may not send players to a school or daycare.")]
        : []),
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

function optionsProblem(options: readonly string[], answer: string): [measured: string, fix: string] | null {
  if (options.length < 2) return [`${options.length} options`, "Give at least two answer options."];
  if (options.some((o) => !o)) return ["blank option", "Fill in or remove the blank answer option."];
  const twice = repeated(options);
  if (twice !== null) return [twice, `Change one of the two "${twice}" options so every option is different.`];
  if (!answer) return ["no answer", "Set correct_answer to one of the options; without it any choice is marked right."];
  if (!options.includes(answer)) return [answer, `Make correct_answer match one of the options exactly; "${answer}" is not among them.`];
  const accepted = options.filter((o) => gradeAnswer({ content: { correct_answer: answer } }, o).isCorrect);
  return accepted.length === 1
    ? null
    : [accepted.join(" / "), `Change the options so only one is accepted; the app marks all of these right: ${accepted.join(", ")}.`];
}

function orderingProblem({ items, correctOrder, raw }: ChallengeDraft): [measured: string, fix: string] | null {
  if (items.length < 3) return [`${items.length} items`, "Give at least three items to put in order."];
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
  if (type === "short_text" && wordCount(correctAnswer) > MAX_TEXT_KEY_WORDS) {
    return [
      correctAnswer,
      `Shorten correct_answer to ${MAX_TEXT_KEY_WORDS} words or fewer, or use multiple choice; typed answers must match it exactly.`,
    ];
  }
  return gradeAnswer({ content: raw }, correctAnswer).isCorrect
    ? null
    : [correctAnswer, "Rewrite correct_answer; the app's grader does not accept it as right."];
}

function oneAnswer(stop: StopDraft, i: number): Finding[] {
  const { challenge } = stop;
  const found: Finding[] = [];
  const add = (problem: [string, string] | null, prefix = "") => {
    if (problem) found.push(finding("one-answer", i, prefix + problem[0], problem[1]));
  };
  if (challenge.type === "multiple_choice") add(optionsProblem(challenge.options, challenge.correctAnswer ?? ""));
  else if (challenge.type === "sorting_ordering") add(orderingProblem(challenge));
  else add(keyProblem(challenge));
  for (const q of stop.readingQuestions) add(optionsProblem(q.options, q.correctAnswer), "reading check: ");

  if (challenge.type === "sorting_ordering" && challenge.items.some((item) => item.includes(","))) {
    found.push(
      finding("ordering-commas", i, null, "Remove commas from the items; the play screen splits a saved order at commas.", "info")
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
    found.push(finding("clue-names-place", i, inClue, `Take "${inClue}" out of the clue and describe the place instead.`));
  }
  stop.hints.slice(0, -1).forEach((hint, k) => {
    const named = place.find(hint);
    if (!named) return;
    found.push(
      finding("hint-names-place", i, `hint ${k + 1}: ${named}`, `Take "${named}" out of clue hint ${k + 1}; only the last hint may name the place.`)
    );
  });
  return found;
}

function givesAway(hint: string, { type, correctAnswer, correctOrder }: ChallengeDraft): boolean {
  if (type === "sorting_ordering") {
    const at = correctOrder.map((item) => hint.toLowerCase().indexOf(item.toLowerCase()));
    return at.length > 1 && at.every((pos, k) => pos >= 0 && (k === 0 || pos > at[k - 1]));
  }
  if (correctAnswer === null) return false;
  if (containsPhrase(hint, correctAnswer)) return true;
  return contentStems(correctAnswer).length >= 2 && overlap(correctAnswer, hint) >= HINT_GIVEAWAY_MATCH;
}

function challengeHints(stop: StopDraft, i: number): Finding[] {
  return stop.challenge.hints.slice(0, -1).flatMap((hint, k) =>
    givesAway(hint, stop.challenge)
      ? [finding("hint-gives-answer", i, `challenge hint ${k + 1}`, `Rewrite challenge hint ${k + 1} so it points to the method, not the answer; only the last hint may give it.`)]
      : []
  );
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
        finding("fact-unverified", i, check.why, `State the ${what}'s answer in this stop's primer in the same words, or add a fact source.`, "info"),
      ];
    case "unsupported":
      return [
        finding("fact-unsupported", i, check.why, `Add the fact behind the ${what} to this stop's primer, or add a fact source.`),
      ];
  }
}

function facts(stop: StopDraft, primers: readonly PrimerDraft[], i: number): Finding[] {
  if (stop.factSources.length > 0) return [];
  const { type, question, options, correctAnswer, correctOrder } = stop.challenge;
  const reading = stop.readingQuestions
    .filter((q) => q.correctAnswer)
    .flatMap((q) => factFinding(checkFact({ question: q.question, options: q.options, answer: q.correctAnswer }, primers, stop.primer), i, "reading check"));
  if (type === "sorting_ordering") {
    return correctOrder.length > 0 ? [...reading, ...factFinding(checkOrder(correctOrder, primers), i, "challenge")] : reading;
  }
  if (correctAnswer === null) return reading;
  return [...reading, ...factFinding(checkFact({ question, options, answer: correctAnswer }, primers, stop.primer), i, "challenge")];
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
