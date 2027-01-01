import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { planHunts } from "@/lib/hunts/planner";
import { checkPlacePack } from "@/lib/hunts/places/place-pack";
import { buildPrompt, finishRun, PROMPT_FILES, submitAnswer, surveyRun, type PromptTexts, type Run, type Submission } from "@/lib/hunts/writer";
import { findNewClaims } from "@/lib/hunts/writer/claims";
import { findHabits, findRepeats, findSameness } from "@/lib/hunts/writer/habits";
import { newVersionIs } from "@/lib/hunts/writer/survey";
import { GOOD, QUILLORY_REQUEST, quilloryPack, solveAnswer } from "./support/writer-run";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const prompts = Object.fromEntries(
  PROMPT_FILES.map((name) => [name, readFileSync(path.resolve(`src/lib/hunts/writer/prompts/${name}.md`), "utf8").replaceAll("\r\n", "\n")])
) as PromptTexts;

function newRun(): Run {
  const planned = planHunts(quilloryPack, QUILLORY_REQUEST);
  if (!planned.ok) throw new Error(planned.error);
  return { runVersion: 1, plan: planned.plans[0], placeNames: quilloryPack.places.map((p) => p.name) };
}
const run = newRun();

const openPieces = (done: readonly Submission[]) => surveyRun(run, done).pieces.filter((p) => p.outcome.state === "open");
const openIds = (done: readonly Submission[]) => openPieces(done).map((p) => p.piece.id);

/** The canned answer for a piece; readers name the right place unless told otherwise. */
function goodAnswer(id: string): unknown {
  const stop = Number(id.match(/^(?:solve|recheck)-(\d)/)?.[1] ?? 0);
  return stop > 0 ? solveAnswer(run.plan.stops[stop - 1].file.place) : GOOD[id];
}

function submit(done: readonly Submission[], piece: string, answer: unknown = goodAnswer(piece), by: Submission["by"] = "model"): Submission[] {
  const raw = typeof answer === "string" ? answer : JSON.stringify(answer);
  const result = submitAnswer(run, done, { piece, raw, by }, prompts);
  if (!result.ok) throw new Error(result.error);
  return [...done, result.submission];
}

/** Hands in good answers until `stopAt` can be worked on, or everything is in. */
function upTo(stopAt: string | null, change: Record<string, unknown> = {}): Submission[] {
  let done: Submission[] = [];
  for (let ids = openIds(done); ids.length > 0; ids = openIds(done)) {
    const id = ids.find((i) => i !== stopAt);
    if (!id || (stopAt && ids.includes(stopAt))) return done;
    done = submit(done, id, change[id] ?? goodAnswer(id));
  }
  return done;
}

const lastNotes = (done: readonly Submission[]) => done.at(-1)!.notes.map((n) => `${n.level} ${n.rule}`);
const promptFor = (done: readonly Submission[], id: string) => {
  const found = surveyRun(run, done).pieces.find((p) => p.piece.id === id)!;
  return buildPrompt(run, found.piece, found.story, found.outcome.state === "open" ? found.outcome.last : null, prompts);
};

describe("AI-sounding habits", () => {
  it.each([
    ["not-x-but-y", "It's not just a pump, but a way of life."],
    ["not-x-but-y", "This isn't a bench. It's a promise."],
    ["whispers", "Listen for whispers of the past."],
    ["whispers", "These walls hold secrets."],
    ["standing-watch", "The old pump stands silent by the road."],
    ["neat-ending", "Maybe that's enough."],
    ["neat-ending", "The real treasure was Gordy."],
    ["neat-ending", "He'd had it all along."],
    ["self-answered-question", "The best part? Nobody noticed."],
    ["quiz-host", "Can you find the pump?"],
    ["vague-drama", "And then something shifted."],
    ["dash", "He left — without the van."],
    ["three-things", "He took a map, a sandwich and a grudge."],
    ["three-things", "No bus. No van. No shoes."],
    ["similes", "It sat like a toad, as if it had paid rent."],
    ["worn-name", "Ask Elara about the van."],
    ["stock-phrase", "It's a hidden gem."],
  ])("finds %s in: %s", (rule, text) => expect(findHabits(text).map((n) => n.rule)).toContain(rule));

  it.each([
    "I'm not proud of the van, but it got us there.",
    "My brother isn't coming. He says his knee is bad.",
    "He sat on the bench and waited for me, and I drove past twice.",
    "She remembers the building better than I do.",
    "I'd forgotten Gordy, and the ladder.",
    "Did he pay? I never asked.",
    "The dent looks like a thumb.",
    "Call him, he says, and he'll come running.",
    "Luz, 36, cannot whistle and is proud of it.",
    "He runs the building, so the boy should know.",
    "Read it, then tell me the count and how badly it went, in one or two sentences.",
  ])("leaves this alone: %s", (text) => expect(findHabits(text)).toEqual([]));

  it("lets three real things stand together", () => {
    const text = "It had a barber, a bank and a bowling alley.";
    expect(findHabits(text).map((n) => n.rule)).toEqual(["three-things"]);
    expect(findHabits(text, "The hall opened with a bowling alley, a bank and a barber.")).toEqual([]);
  });

  it("finds sameness between stops", () => {
    const first = "I sold the van. Then I bought it back from the same man for twice the price.";
    const rules = (text: string) => findSameness(text, [first]).map((n) => n.rule);
    expect(rules("I sold my coat to a man who said it was for his wife.")).toEqual(["same-opening"]);
    expect(rules("My knee went. So I sat on the wall and told everybody that I was waiting.")).toEqual(["same-shape"]);
    expect(rules("Nobody asked about the coat, so I told them anyway.")).toEqual([]);
    expect(findRepeats("He said it was a small dent again.", ["I think it was a small dent."], "")).toHaveLength(1);
    expect(findRepeats("He said it was a small dent again.", ["I think it was a small dent."], "So it was a small dent.")).toEqual([]);
  });
});

describe("claims nobody supplied", () => {
  const facts = "The Marrowby Pump has 3 iron spouts. It was cast in 1904 by Tobiah Wick. Walk north.";
  const rules = (text: string) => findNewClaims(text, facts).map((n) => `${n.level} ${n.rule}`);

  it.each([
    ["The pump was cast in 1912.", "must new-number"],
    ["There are twelve of them.", "must new-number"],
    ["I came with two friends.", "should new-number"],
    ["They say Gordy broke it.", "must new-name"],
    ["Look for the red door.", "should new-detail"],
    ["Turn and head east.", "must new-direction"],
    ["It's the one on your left.", "must new-direction"],
  ])("%s", (text, rule) => expect(rules(text)).toContain(rule));

  it.each([
    "Tobiah cast this one in 1904, and I've never forgiven him.",
    "Count the iron spouts. I make it three.",
    "Write one or two sentences for me.",
    'He said, "Look at the pump." I did.',
    "I'd go north if I were you, on Sunday.",
  ])("allows: %s", (text) => expect(rules(text)).toEqual([]));

  it("knows two words for one thing", () => expect(findNewClaims("Look at the stairs.", "The river is the glass staircase.")).toEqual([]));
});

describe("each piece", () => {
  it("starts from a pack that is itself valid, and a plan with every kind of help", () => {
    expect(checkPlacePack(quilloryPack, "2027-01-15").errors).toEqual([]);
    expect(run.plan.stops.map((s) => s.file.type)).toEqual(["photo_observation", "multiple_choice", "short_text", "creative_writing"]);
  });

  it("accepts every canned good answer with no notes", () => {
    const done = upTo(null);
    expect(done.filter((s) => s.notes.length > 0).map((s) => [s.piece, s.notes])).toEqual([]);
    expect(surveyRun(run, done).complete).toBe(true);
  });

  const good = <T extends object>(id: string, change: Partial<T>) => ({ ...(GOOD[id] as T), ...change });
  it.each([
    ["clue-1", good("clue-1", { clue: "I need to be at the Quillory Ferry Office before my sister, because the clock there runs nine minutes fast." }), "must clue-names-place"],
    ["clue-1", good("clue-1", { clue: "Late again." }), "should clue-length"],
    ["clue-1", good("clue-1", { hints: ["Head for the boats.", "Climb up the wall and look for the clock."] }), "must safety-text"],
    ["clue-1", good("clue-1", { clue: "My sister once told me a clock can be wrong on purpose since the day it was hung, and I laughed at her for it." }), "should copied"],
    ["clue-1", good("clue-1", { clue: "My sister waits by a clock that somebody set nine minutes fast. It's a timeless arrangement, and I resent it." }), "should out-of-voice"],
    ["clue-1", good("clue-1", { clue: "The Old Lighthouse is gone, so meet my sister at a clock that somebody set nine minutes fast." }), "must gone-place"],
    ["clue-2", good("clue-2", { clue: "I still have to get the borrowed raincoat back to my sister before supper. The dogs here have a place of their own to drink." }), "should backstory"],
    ["challenge-2", good("challenge-2", { question: "Tell me in a sentence: whose dog do I blame for starting it?" }), "should wrong-task"],
    ["challenge-4", good("challenge-4", { question: `I hung the raincoat on the hook and the bus ticket fell out. ${"Then she told me another thing about that morning. ".repeat(9)}Write her a note.` }), "should crowded-ending"],
    ["clue-2", good("clue-2", { hints: ["Go and stand on the slipway.", "Look for the low spout."] }), "should keep-away"],
    ["challenge-3", good("challenge-3", { challenge_hints: ["Find the letters first.", "Hand on heart, he signed it.", "Say what he owes."] }), "should phrase-again"],
    ["challenge-2", good("challenge-2", { correct_answer: "The mayor's own dog" }), "should answer-in-clue"],
    ["challenge-2", good("challenge-2", { correct_answer: "He's not sorry", primer: { title: "x", text: "He's not sorry." } }), "should answer-in-clue"],
    ["challenge-1", good("challenge-1", { question: "Take a photo of your shoes, and I'll tell my sister they were wet. Mind the bus ticket." }), null],
    ["challenge-2", good("challenge-2", { question: "Was it the mayor's terrier who drank here first?" }), "must answer-in-question"],
    ["challenge-2", good("challenge-2", { wrong_answers: ["A cat", "A gull"], correct_answer: "The mayor's terrier, first to drink from the low spout" }), "should longest-option"],
    ["challenge-2", good("challenge-2", { challenge_hints: ["It was the mayor's terrier.", "Read it again.", "The mayor's terrier."] }), "must hint-gives-answer"],
    ["challenge-4", good("challenge-4", { question: "I've hung the raincoat on the hook where the veil was. Write my sister a note to leave with it.", challenge_hints: ["Be kind.", "Be brief.", "Say sorry."] }), "should planted-thing"],
    ["beats", good("beats", { planted: { thing: "silver spoon", stop: 1, payoff: "It was hers." } }), "must not-paid-off"],
    ["frame", good("frame", { title: "Port Quillory Scavenger Hunt" }), "should generic-title"],
    ["judge-1", good("judge-1", { line: "This line is nowhere." }), "must not-a-quote"],
    ["solve-1", solveAnswer("The Moon"), "must not-a-choice"],
  ])("%s: gives a note on a bad answer (%#)", (id, answer, rule) => {
    const notes = lastNotes(submit(upTo(id), id, answer));
    if (rule === null) expect(notes).toEqual([]);
    else expect(notes).toContain(rule);
  });

  it("asks for the odd detail when a stop leaves it out", () => {
    const plain = { clue: "I hid from my sister round here once with the raincoat over my head, and she walked straight past me twice.", hints: ["Start here.", "Look about you."] };
    const done = submit(submit(submit(submit(upTo("clue-1"), "clue-1", plain), "clue-1", plain), "clue-1", plain), "challenge-1", {
      ...(GOOD["challenge-1"] as object), question: "Take a photo of your shoes. I'll tell my sister they were wet. Mind the bus ticket.",
      challenge_hints: ["Shoes.", "Both of them.", "Any shoes will do."],
    });
    expect(lastNotes(done)).toContain("should odd-detail-unused");
  });

  it("reads JSON out of a fence, and says what is wrong with anything else", () => {
    const fenced = `Here you go:\n\`\`\`json\n${JSON.stringify(GOOD.pick)}\n\`\`\``;
    expect(submit(upTo("pick"), "pick", fenced).at(-1)!.accepted).toBe(true);
    const broken = submit(upTo("pick"), "pick", "I choose the first").at(-1)!;
    expect(broken).toMatchObject({ accepted: false, usable: false, notes: [{ rule: "format" }] });
    expect(submit(upTo("pick"), "pick", { pick: 9, why: "x" }).at(-1)!.notes[0].text).toContain("pick");
  });
});

describe("prompts", () => {
  const ready = upTo("clue-3");

  it("give a stop its own facts and the clue before, and not the other stops", () => {
    const prompt = promptFor(ready, "clue-3");
    expect(prompt).toContain("paid for forty steps");
    expect(prompt).toContain("My own dog did it");
    expect(prompt).toContain("Would never say: marvel");
    expect(prompt).toContain("if it fits: that's between us");
    expect(prompt).not.toContain("don't write that down");
    expect(prompt).not.toContain("wedding veil");
    expect(prompt).not.toMatch(/\{\{|undefined|\[object/);
  });

  it("show the solver only what a player sees", () => {
    const done = upTo("solve-2");
    const clueOnly = promptFor(done, "solve-2");
    expect(clueOnly).toContain("Marrowby Pump");
    expect(clueOnly).not.toContain("Hint 1");
    expect(clueOnly).not.toContain("low spout for dogs");
    const missed = submit(done, "solve-2", solveAnswer("Harrow Net Loft"));
    expect(promptFor(missed, "solve-2-hint-1")).toContain("Hint 1: Walk north");
    expect(promptFor(missed, "solve-2-hint-1")).not.toContain("Hint 2");
  });

  it("tell the judge neither the story sheet nor who wrote it", () => {
    const prompt = promptFor(upTo("judge-1"), "judge-1");
    expect(prompt).toContain("STOP 4");
    expect(prompt).not.toMatch(/\bAI\b|model|Narrator:|House rules/);
    expect(promptFor(upTo("judge-2"), "judge-2")).not.toContain("STOP 2");
  });

  it("send a rejected answer back with its notes", () => {
    const done = submit(ready, "clue-3", { ...(GOOD["clue-3"] as object), hints: ["Go east.", "Count the steps."] });
    const prompt = promptFor(done, "clue-3");
    expect(prompt).toContain("Go east.");
    expect(prompt).toContain('Nobody told you "east"');
  });

  it("start the third try from nothing, with the notes and not the answer", () => {
    const bad = { ...(GOOD["clue-3"] as object), hints: ["Go east.", "Count the steps."] };
    const prompt = promptFor(submit(submit(ready, "clue-3", bad), "clue-3", bad), "clue-3");
    expect(prompt).not.toContain("Go east.");
    expect(prompt).toContain('Nobody told you "east"');
    expect(prompt).toContain("Start fresh");
  });

  it("keep the ending for the last question", () => {
    expect(promptFor(upTo("clue-4"), "clue-4")).toContain("don't tell the ending in the clue");
    expect(promptFor(upTo("challenge-4"), "challenge-4")).toContain("This is the end of the story");
  });

  it("stay small", () => {
    const longest = Math.max(...surveyRun(run, upTo(null)).pieces.map(({ piece }) => promptFor(upTo(null), piece.id).length));
    expect(longest).toBeLessThan(9000);
  });
});

describe("a run", () => {
  it("hands out pieces that don't depend on each other together", () => {
    expect(openIds([])).toEqual(["premises"]);
    expect(openIds(upTo("voice"))).toEqual(["voice", "beats"]);
    expect(openIds(upTo("clue-2"))).toEqual(["challenge-1", "clue-2"]);
    expect(openIds(upTo("solve-1"))).toEqual(["solve-1", "solve-2", "solve-3", "solve-4"]);
  });

  it("takes side-by-side answers in any order", () => {
    const start = upTo("clue-2");
    const one = submit(submit(start, "challenge-1"), "clue-2");
    const other = submit(submit(start, "clue-2"), "challenge-1");
    expect(surveyRun(run, one).story).toEqual(surveyRun(run, other).story);
    expect(surveyRun(run, [...one].reverse()).story).toEqual(surveyRun(run, one).story);
  });

  it("stops asking after three tries, and keeps the best one that is only weak", () => {
    const dashes = { ...(GOOD["clue-1"] as object), clue: "My sister trusts a clock that is nine minutes fast — and it's a hidden gem — so I'm late." };
    const dash = { ...(GOOD["clue-1"] as object), clue: "My sister trusts a clock that is nine minutes fast — so I'm late with the raincoat." };
    let done = upTo("clue-1");
    for (const answer of [dashes, dash, dashes]) done = submit(done, "clue-1", answer);
    const { outcome } = surveyRun(run, done).pieces.find((p) => p.piece.id === "clue-1")!;
    expect(outcome).toMatchObject({ state: "done", tries: 3, answer: dash, flags: [{ rule: "dash" }] });
    expect(() => submit(done, "clue-1")).toThrow("already done");
    expect(openIds(done)).toContain("clue-2");
  });

  it("waits for a person when all three tries are wrong, and goes on with what they write", () => {
    const wrong = { ...(GOOD["clue-1"] as object), hints: ["Go to the Quillory Ferry Office.", "Look up."] };
    let done = upTo("clue-1");
    for (let i = 0; i < 3; i++) done = submit(done, "clue-1", wrong);
    expect(openIds(done)).toEqual([]);
    expect(surveyRun(run, done).complete).toBe(false);
    expect(() => submit(done, "clue-1")).toThrow("--person");
    expect(finishRun(run, done)).toMatchObject({ ok: false, error: expect.stringContaining("clue-1") });
    expect(submit(done, "clue-1", wrong, "person").at(-1)!.accepted).toBe(false);
    expect(openIds(submit(done, "clue-1", GOOD["clue-1"], "person"))).toEqual(["challenge-1", "clue-2"]);
  });

  it("refuses a piece that isn't ready or doesn't exist", () => {
    expect(() => submit([], "clue-1", GOOD["clue-1"])).toThrow("Open: premises");
    expect(() => submit(upTo("pick"), "judge-9", {})).toThrow("no piece");
  });

  it("writes a piece again when a reader finds something the facts don't say", () => {
    const line = "Find where the dogs got their own place to drink, because I want to know who spoiled them first.";
    expect(openIds(upTo("facts-1"))).toEqual(["facts-1", "facts-2", "facts-3", "facts-4"]);
    const done = upTo("correct-clue-2", { "facts-2": { claims: [{ line, why: "Nobody spoiled them.", harm: "false fact" }] } });
    expect(promptFor(done, "correct-clue-2")).toContain("Nobody spoiled them.");
    const clue = { ...(GOOD["clue-2"] as object), clue: "About the rip. My terrier did it, and he's not sorry. There's a spout for dogs up the way, and he thinks they built it for him." };
    const survey = surveyRun(run, submit(done, "correct-clue-2", clue));
    expect(survey.story.clues[1]).toEqual(clue);
    expect(survey.claims).toEqual([{ stop: 2, line, why: "Nobody spoiled them.", corrected: true }]);
    expect(survey.pieces.filter((p) => p.outcome.state === "open").map((p) => p.piece.id)).toEqual(["facts-3", "facts-4"]);
    const harmless = upTo("judge-1", { "facts-2": { claims: [{ line, why: "dogs are spoiled", harm: "none" }] } });
    expect(openIds(harmless)).toEqual(["judge-1"]);
    expect(lastNotes(submit(upTo("facts-1"), "facts-1", { claims: [{ line: "It was never said.", why: "x", harm: "false fact" }] }))).toEqual(["must not-a-quote"]);
  });

  it("keeps whichever version the blind reader liked better", () => {
    const line = "Mine drinks out of the bath";
    const isNew = newVersionIs(run.plan, "compare-1");
    const kept = upTo(null, { "compare-1": { pick: isNew, why: "bath" } });
    const dropped = upTo(null, { "compare-1": { pick: isNew === "X" ? "Y" : "X", why: "short" } });
    const primer = (done: Submission[]) => surveyRun(run, done).story.challenges[1]!.primer!.text;
    expect(primer(kept)).toContain(line);
    expect(primer(dropped)).not.toContain(line);
    expect(surveyRun(run, kept).edits.map((e) => [e.target, e.stop])).toEqual([["challenge", 2], ["clue", 3]]);
  });

  it("never lets the model change what a person wrote", () => {
    const own = { ...(GOOD["challenge-2"] as object), task_title: "Whose dog was it" };
    const done = upTo(null);
    const mine = submit(done, "challenge-2", own, "person");
    const survey = surveyRun(run, mine);
    expect(survey.story.challenges[1]).toEqual(own);
    expect(survey.edits[0].result).toBe("not rewritten");
  });

  it("asks for new hints when a reader can't place a stop, and checks them once", () => {
    const wrong = solveAnswer("Harrow Net Loft");
    let done = upTo("solve-2");
    for (const id of ["solve-2", "solve-2-hint-1", "solve-2-hint-2"]) done = submit(done, id, wrong);
    expect(promptFor(done, "fix-2")).toContain("went to the wrong place: Harrow Net Loft");
    const hints = ["Go north from the boats.", "Find the basin with a low spout that dogs drank from."];
    done = submit(done, "fix-2", { hints });
    expect(promptFor(done, "recheck-2")).toContain(hints[1]);
    const solved = surveyRun(run, submit(done, "recheck-2"));
    expect(solved.solves[1]).toMatchObject({ solved: "after new hints", giveaway: false });
    expect(solved.story.clues[1]!.hints).toEqual(hints);
    const lost = surveyRun(run, submit(done, "recheck-2", wrong));
    expect(lost.solves[1].solved).toBe("only when named");
  });

  it("points out a clue that gives the place away", () => {
    const done = submit(upTo("solve-1"), "solve-1", solveAnswer("Quillory Ferry Office", "certain"));
    expect(surveyRun(run, done).solves[0]).toMatchObject({ solved: "from the clue", giveaway: true });
  });
});

describe("write-hunt.mjs", () => {
  let dir: string;
  const script = path.resolve("scripts/write-hunt.mjs");
  const call = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  const start = (folder: string) =>
    call("start", "--run", folder, "--pack", path.join(dir, "pack.json"), "--stops", "4", "--minutes", "31", "--seed", "10", "--start", "ferry-office");
  const answerFile = (id: string) => {
    const file = path.join(dir, `${id}.answer.json`);
    writeFileSync(file, JSON.stringify(goodAnswer(id)));
    return file;
  };
  const submitArgs = (folder: string, id: string) => ["submit", "--run", folder, "--piece", id, "--answer", answerFile(id)];
  const submitLater = (folder: string, id: string) =>
    new Promise<number | null>((resolve) => spawn(process.execPath, [script, ...submitArgs(folder, id)]).on("close", resolve));

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "write-hunt-"));
    writeFileSync(path.join(dir, "pack.json"), JSON.stringify(quilloryPack));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("goes from a plan to a hunt file that passes the import dry run, picking up where it left off", async () => {
    const folder = path.join(dir, "full");
    const started = start(folder);
    expect(started.status, started.stderr).toBe(0);
    expect(start(folder).stderr).toContain("already holds a run");
    expect(call("finish", "--run", folder).status).toBe(1);

    // Every call is a new process that knows only what the folder holds.
    const openNow = () => {
      const listed = call("next", "--run", folder, "--list");
      expect(listed.status, listed.stderr).toBe(0);
      return [...listed.stdout.matchAll(/^(\S+) {2}try \d/gm)].map((m) => m[1]);
    };
    const submitAll = async (ids: string[]) => expect(await Promise.all(ids.map((id) => submitLater(folder, id)))).toEqual(ids.map(() => 0));
    expect(openNow()).toEqual(["premises"]);
    await submitAll(["premises"]);
    expect(existsSync(path.join(folder, "prompts", "premises.1.md"))).toBe(true);
    // The middle is tested above without a process for each answer, which would take minutes.
    for (const done of upTo("solve-1").filter((s) => s.piece !== "premises")) {
      writeFileSync(path.join(folder, "answers", `${done.piece}.${done.number}.json`), JSON.stringify(done));
    }
    expect(openNow()).toEqual(["solve-1", "solve-2", "solve-3", "solve-4"]);
    await submitAll(["solve-3", "solve-1", "solve-4", "solve-2"]);
    expect(openNow()).toEqual([]);
    expect(call("status", "--run", folder).stdout).toContain("Every piece is in");

    const finished = call("finish", "--run", folder);
    expect(finished.status, finished.stderr).toBe(0);
    const report = readFileSync(path.join(folder, "report.md"), "utf8");
    expect(report).toContain("Nobody has confirmed this can still be seen");
    expect(report).toContain("from the clue");
    expect(report).toMatch(/\d+ pieces, \d+ answers/);
    const dryRun = spawnSync(process.execPath, [path.resolve("scripts/import-hunt.mjs"), path.join(folder, "hunt.json")], { encoding: "utf8" });
    expect(dryRun.status, dryRun.stdout + dryRun.stderr).toBe(0);
  });

  it("prints a prompt, takes notes back, and never stores the same try twice", async () => {
    const folder = path.join(dir, "race");
    start(folder);
    expect(call("next", "--run", folder).stdout).toContain("three premises");
    const bad = path.join(dir, "bad.json");
    writeFileSync(bad, "no idea");
    const rejected = call("submit", "--run", folder, "--piece", "premises", "--answer", bad);
    expect(rejected.status).toBe(1);
    expect(rejected.stdout).toContain("2 tries left");
    expect(call("next", "--run", folder, "--list").stdout).toContain("try 2");

    const codes = await Promise.all([1, 2, 3].map(() => submitLater(folder, "premises")));
    expect(codes.filter((c) => c === 0)).toHaveLength(1);
    expect(readdirSync(path.join(folder, "answers")).sort()).toEqual(["premises.1.json", "premises.2.json"]);
  });

  it("keeps runs out of the public repo", () => {
    expect(start(path.resolve("docs/my-run")).stderr).toContain("Keep runs out of the repo");
    expect(readFileSync(path.resolve(".gitignore"), "utf8")).toContain("/hunt-runs/");
    expect(call("next").status).toBe(2);
    expect(call("sing", "--run", dir).status).toBe(2);
  });
});
