import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { planHunts } from "@/lib/hunts/planner";
import { checkPlacePack } from "@/lib/hunts/places/place-pack";
import { buildPrompt, finishRun, PROMPT_FILES, submitAnswer, surveyRun, type PromptTexts, type Run, type Submission } from "@/lib/hunts/writer";
import { findInnerLife, findNewClaims } from "@/lib/hunts/writer/claims";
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
    "You say he was late. Okay, Okay, he was.",
  ])("allows: %s", (text) => expect(rules(text)).toEqual([]));

  it("keeps feelings and words away from real people, and lets the story's people have them", () => {
    const facts = "Ames tracked the tours of famous singers and booked them for less than their usual fee.";
    const found = (text: string) => findInnerLife(text, facts, ["Gordy"]).length;
    // The line that got through in the first round, with the real man taken out of it.
    expect(found("My uncle says a man around here got famous singers to town for a small fee, and he was proud of it.")).toBe(1);
    expect(found("Ames said he never paid full price.")).toBe(1);
    expect(found("Ames booked famous singers for less than their usual fee.")).toBe(0);
    expect(found("Gordy says he booked famous singers, and he was proud of it.")).toBe(0);
    expect(found("He was sorry about the coat.")).toBe(0);
  });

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
  const firstPremise = (change: object) => {
    const [first, ...rest] = (GOOD.premises as { premises: object[] }).premises;
    return { premises: [{ ...first, ...change }, ...rest] };
  };
  const beatsWith = (at: number, change: object) => ({ ...(GOOD.beats as object), beats: (GOOD.beats as { beats: object[] }).beats.map((b, i) => (i === at ? { ...b, ...change } : b)) });
  it.each([
    ["premises", firstPremise({ other: "Gordy, her tenant, who owes Luz money" }), "must too-many-people"],
    ["premises", firstPremise({ line: "Colleen wants her raincoat back and Gordy tore it." }), "must no-job"],
    ["premises", firstPremise({ line: `You check his story. ${"And then there is the other thing. ".repeat(8)}` }), "must long-line"],
    ["premises", firstPremise({ last_act: "The player phones Gordy, and he owns up." }), "must last-act"],
    ["premises", firstPremise({ last_act: "Colleen gets the raincoat back." }), "must last-act"],
    ["voice", good("voice", { samples: ["Luz is always late.", "Anyway.", "That chair again.", "It rained on me twice."] }), "should sample-names"],
    ["beats", beatsWith(0, { shows: "Gordy is not somebody to trust with a borrowed thing." }), "should beat-ignores-stop"],
    ["beats", beatsWith(0, { said: "Gordy says the clock runs nine minutes fast." }), "must only-trivia"],
    ["beats", beatsWith(0, { shows: "The office clock runs nine minutes fast, and that doesn't prove anything about his watch." }), "should decides-nothing"],
    ["beats", beatsWith(0, { said: "Gordy says he left the raincoat under the office clock and was early." }), "should left-behind"],
    ["beats", beatsWith(0, { so: "They feel like walking on a bit." }), "should no-link"],
    ["beats", beatsWith(3, { so: "Colleen forgives him." }), "must last-act"],
    ["beats", beatsWith(3, { said: "He says he left the raincoat there.", shows: "The family at the loft sewed a veil out of a net." , so: "The player writes to him." }), "should truth-missing"],
    ["beats", beatsWith(1, { shows: "The pump has a low spout for dogs, and Luz saw Gordy there." }), "must too-many-people"],
    ["beats", beatsWith(1, { said: "Gordy says he lifted his dog up to this pump in the raincoat in 1904." }), "should before-their-time"],
    ["frame", good("frame", { description: "Everybody loves a rainy day by the sea." }), "should unclear-job"],
    ["frame", good("frame", { title: "Port Quillory Scavenger Hunt" }), "should generic-title"],
    ["clue-1", good("clue-1", { clue: "I need to be at the Quillory Ferry Office before Gordy, because the clock there runs nine minutes fast." }), "must clue-names-place"],
    ["clue-1", good("clue-1", { clue: "Colleen wants to know about Gordy's Friday. He set his watch by a clock that somebody made run nine minutes fast." }), "should third-person"],
    ["clue-1", good("clue-1", { clue: "Late again." }), "should clue-length"],
    ["clue-1", good("clue-1", { clue: "Gordy lied. I knew it. I said so. You heard me. Find the clock that is nine minutes fast." }), "should long-clue"],
    ["clue-1", good("clue-1", { hints: ["Head for the boats.", "Climb up the wall and look for the clock."] }), "must safety-text"],
    ["clue-1", good("clue-1", { clue: "Gordy once told me a clock can be wrong on purpose since the day it was hung, and I laughed at him for it." }), "should copied"],
    ["clue-1", good("clue-1", { clue: "The Old Lighthouse is gone, so start at a clock that somebody set nine minutes fast." }), "must gone-place"],
    ["clue-2", good("clue-2", { hints: ["Go and stand on the slipway.", "Look for the low spout."] }), "must keep-away"],
    ["clue-2", good("clue-2", { clue: "He wasn't on time. Next come the slipway and his dog. Find the place where the dogs were given their own way to drink." }), "should keep-away"],
    ["clue-3", good("clue-3", { clue: "A mason was paid for forty steps and built fewer, and he was proud of it. Go and stand at the foot of his work." }), "must real-person"],
    ["challenge-1", good("challenge-1", { question: "Take a photo of the clock over the ticket window with your own phone beside it. I want eyes on the place before I believe a word of his." }), "should finding-missing"],
    ["challenge-1", good("challenge-1", { question: "I have been thinking about Gordy all week. Take a photo of the clock over the ticket window. It was nine minutes fast, so he made that up." }), "should task-first"],
    ["challenge-1", good("challenge-1", { question: `Take a photo of the clock. ${"It was nine minutes fast and he knew it. ".repeat(8)}` }), "should long-question"],
    ["challenge-2", good("challenge-2", { question: "Tell me in a sentence: what does the pump say about Gordy?" }), "should wrong-task"],
    ["challenge-2", good("challenge-2", { question: "The spout for the dogs is set low, and the terrier drank from it on its own feet. Gordy says he had to hold his dog up to drink here. Which of those things can't be right?" }), "should worked-out"],
    ["challenge-2", good("challenge-2", { correct_answer: "had to hold his dog up" }), "must answer-in-question"],
    ["challenge-2", good("challenge-2", { correct_answer: "a low spout, just for dogs" }), "should matched-words"],
    ["challenge-2", good("challenge-2", { correct_answer: "It has its own water" }), "should answer-in-clue"],
    ["challenge-2", good("challenge-2", { wrong_answers: ["His dog belongs to the mayor", "Gravity was different"] }), "should not-tempting"],
    ["challenge-2", good("challenge-2", { wrong_answers: ["A terrier", "The mayor"] }), "should longest-option"],
    ["challenge-2", good("challenge-2", { challenge_hints: ["He never saw this pump.", "Read it again.", "He never saw this pump."] }), "must hint-gives-answer"],
    ["challenge-4", good("challenge-4", { question: "Write Gordy the true story in three or four sentences, and put in one thing you can see from there. They sewed a veil out of a net here. Bring back the clock and the forty steps, so that his Friday can be checked against them." }), "should truth-missing"],
    ["quiz-2", good("quiz-2", { pick: "Something else" }), "must not-a-choice"],
    ["judge", good("judge", { line: "This line is nowhere." }), "must not-a-quote"],
    ["solve-1", solveAnswer("The Moon"), "must not-a-choice"],
  ])("%s: gives a note on a bad answer (%#)", (id, answer, rule) => {
    expect(lastNotes(submit(upTo(id), id, answer))).toContain(rule);
  });

  it("takes the narrator for the first person named, whatever order the names are listed in", () => {
    // "Mitch, Gordy's landlord" once made the writers speak as Gordy, who comes first in the list of names.
    const mitch = (id: string) => JSON.parse(JSON.stringify(GOOD[id]).replaceAll("Colleen, a landlord", "Mitch, Gordy's landlord").replaceAll("Colleen", "Mitch"));
    const ready = upTo("clue-1", Object.fromEntries(["premises", "beats", "frame"].map((id) => [id, mitch(id)])));
    expect(lastNotes(submit(ready, "clue-1"))).toEqual([]);
    const spoken = { ...(GOOD["clue-1"] as object), clue: "Mitch wants to know about Gordy's Friday. He set his watch by a clock that somebody made run nine minutes fast." };
    expect(submit(ready, "clue-1", spoken).at(-1)!.notes.map((n) => n.text).join()).toContain("You are Mitch.");
  });

  it("lets a narrator's own message be called by their name", () => {
    const { question } = GOOD["challenge-4"] as { question: string };
    const asked = good("challenge-4", { question: question.replace("Write the true story of Gordy and the raincoat", "Write Colleen's reply to Gordy about the raincoat") });
    expect(lastNotes(submit(upTo("challenge-4"), "challenge-4", asked))).not.toContain("should third-person");
  });

  it("takes a time to keep away for a time, not a place", () => {
    const busy: Run = { ...run, plan: { ...run.plan, stops: run.plan.stops.map((s) => ({ ...s, avoid: ["Ticket days, when crowds arrive"] })) } };
    const result = submitAnswer(busy, upTo("clue-1"), { piece: "clue-1", raw: JSON.stringify(GOOD["clue-1"]), by: "model" }, prompts);
    expect(result.ok && result.submission.notes).toEqual([]);
  });

  it("asks for the odd detail when a stop leaves it out", () => {
    const plain = { clue: "Gordy's Friday starts round here, he says, and I have my doubts about every word of it. Go and see.", hints: ["Start here.", "Look about you."] };
    const done = submit(submit(upTo("clue-1"), "clue-1", plain), "challenge-1", {
      ...(GOOD["challenge-1"] as object), question: "Take a photo of your shoes. Gordy says his were wet.", challenge_hints: ["Shoes.", "Both of them.", "Any shoes will do."],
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

  it("give a stop its own facts and why the player is going there, and not the other stops", () => {
    const prompt = promptFor(ready, "clue-3");
    expect(prompt).toContain("paid for forty steps");
    expect(prompt).toContain("He never saw the pump");
    expect(prompt).toContain("You are the narrator");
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
    const prompt = promptFor(upTo("judge"), "judge");
    expect(prompt).toContain("STOP 4");
    expect(prompt).not.toMatch(/\bAI\b|model|Narrator:|House rules/);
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

  it("say which claims get caught, with one in the middle that holds up", () => {
    const marks = promptFor(upTo("beats"), "beats").match(/^ {3}(?:TRUE|CAUGHT)$/gm)!.map((m) => m.trim());
    expect(marks).toHaveLength(4);
    expect(marks.filter((m) => m === "TRUE")).toHaveLength(1);
    expect([marks[0], marks[3]]).toEqual(["CAUGHT", "CAUGHT"]);
  });

  it("leave the ending to the player", () => {
    expect(promptFor(upTo("clue-4"), "clue-4")).not.toContain("settles whether Colleen lends");
    expect(promptFor(upTo("challenge-4"), "challenge-4")).toContain("what they write is how it ends");
  });

  it("show the cold reader only what a player is given", () => {
    const prompt = promptFor(upTo("cold-1"), "cold-1");
    expect(prompt).toContain("You check his story at each place he names");
    expect(prompt).toContain("His dog belongs to the mayor / ");
    expect(prompt).not.toMatch(/Hint|Narrator|Quillory|Picture him doing it|I want to believe him/);
  });

  it("show the quiz reader the choices, and not which is right", () => {
    const prompt = promptFor(upTo("quiz-2"), "quiz-2");
    expect(prompt).toContain("- He never saw this pump");
    expect(prompt).not.toContain("wouldn't say that");
  });

  it("name no real place", () => {
    const text = Object.values(prompts).join("\n");
    expect(text).not.toMatch(/\b(?:BYU|Provo|Clark|Maeser|carillon|Creamery)\b/i);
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
    expect(openIds(upTo("facts-1"))).toEqual(["facts-1", "facts-2", "quiz-2", "facts-3", "facts-4"]);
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
    const dashes = { ...(GOOD["clue-1"] as object), clue: "Gordy trusts a clock that is nine minutes fast — and it's a hidden gem — so he was late to begin with." };
    const dash = { ...(GOOD["clue-1"] as object), clue: "Gordy trusts a clock that is nine minutes fast — so he was late with the raincoat." };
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

  const line = "Find the place where the dogs were given their own way to drink.";
  const claim = (change: object = {}) => ({ claims: [{ line, why: "Nobody gave them anything.", harm: "false fact", ...change }] });
  const clue = { ...(GOOD["clue-2"] as object), clue: "So he wasn't on time. He says he held his dog up to drink next. There's a low spout for dogs up the way, and I'd like to know what he was holding." };

  it("writes a piece again when a reader doubts it, and then has the new words read too", () => {
    const done = upTo("correct-clue-2", { "facts-2": claim() });
    expect(promptFor(done, "correct-clue-2")).toContain("Nobody gave them anything.");
    const mended = submit(done, "correct-clue-2", clue);
    expect(surveyRun(run, mended).story.clues[1]).toEqual(clue);
    expect(surveyRun(run, mended).doubts).toMatchObject([{ stop: 2, settled: true }]);
    expect(openIds(mended)).toEqual(["facts-2-2", "facts-3", "facts-4"]);
    expect(promptFor(mended, "facts-2-2")).toContain("what he was holding");
  });

  it("leaves a harmless doubt alone, and refuses one that quotes nothing", () => {
    expect(openIds(upTo("judge", { "facts-2": claim({ harm: "none" }) }))).toEqual(["judge"]);
    expect(lastNotes(submit(upTo("facts-1"), "facts-1", claim()))).toEqual(["must not-a-quote"]);
  });

  it("gives up on a doubt after two corrections, and tells a person", () => {
    const stays = { ...clue, clue: `So he wasn't on time. He held his dog up to drink, he says. ${line}` };
    const done = upTo("judge", { "facts-2": claim(), "correct-clue-2": stays, "facts-2-2": claim(), "correct-clue-2-2": stays });
    // The same words need no second reading.
    expect(surveyRun(run, done).doubts.map((d) => d.settled)).toEqual([true, true]);
    const other = { ...clue, clue: `He wasn't on time, and he says he held his dog up to drink. ${line}` };
    const last = { ...clue, clue: `On time he was not. He held his dog up to drink, he says. ${line}` };
    const stuck = upTo("judge", { "facts-2": claim(), "correct-clue-2": other, "facts-2-2": claim(), "correct-clue-2-2": last, "facts-2-3": claim() });
    expect(surveyRun(run, stuck).doubts.map((d) => d.settled)).toEqual([true, true, false]);
  });

  it("reads again whatever the editor, the cold reader or the hint fixer changed", () => {
    const isNew = newVersionIs(run.plan, "compare");
    expect(openIds(upTo("facts-2-2", { compare: { pick: isNew, why: "dogs" } }))).toEqual(["facts-2-2", "quiz-2-2"]);
    expect(openIds(upTo("cold-1", { compare: { pick: isNew === "X" ? "Y" : "X", why: "short" } }))).toEqual(["cold-1"]);
  });

  it("keeps whichever version the blind reader liked better", () => {
    const isNew = newVersionIs(run.plan, "compare");
    const primer = (pick: string) => surveyRun(run, upTo(null, { compare: { pick, why: "dogs" } })).story.challenges[1]!.primer!.text;
    expect(primer(isNew)).toContain("I've met dogs");
    expect(primer(isNew === "X" ? "Y" : "X")).not.toContain("I've met dogs");
  });

  it("sends a graded question back when a reader picks another answer, or could defend one", () => {
    const quiz = GOOD["quiz-2"] as object;
    const wrong = upTo("correct-challenge-2", { "quiz-2": { ...quiz, pick: "Only a terrier could drink here", because: "It says so." } });
    expect(promptFor(wrong, "correct-challenge-2")).toContain('a careful reader chose "Only a terrier could drink here"');
    const open = upTo("correct-challenge-2", { "quiz-2": { ...quiz, also_right: ["His dog belongs to the mayor"] } });
    expect(promptFor(open, "correct-challenge-2")).toContain("could be argued for too");
  });

  it("mends the plain story before any of it is styled", () => {
    const lost = { retell: "x", breaks: [{ stop: 2, why: "Nobody said there was a dog.", kind: "can't say why they go there" }] };
    const done = upTo("beats-2", { outline: lost });
    expect(openIds(done)).toEqual(["beats-2"]);
    expect(promptFor(done, "beats-2")).toContain("Nobody said there was a dog.");
    const again = submit(done, "beats-2", GOOD.beats);
    expect(openIds(again)).toEqual(["outline-2"]);
    expect(openIds(submit(again, "outline-2", GOOD.outline))).toEqual(["frame"]);
    // It is mended twice and then taken as it is.
    expect(openIds(submit(submit(again, "outline-2", lost), "beats-3", GOOD.beats))).toEqual(["frame"]);
    const quibble = { retell: "x", breaks: [{ stop: 2, why: "Dogs can jump.", kind: "quibble" }] };
    expect(openIds(upTo("frame", { outline: quibble }))).toEqual(["frame"]);
  });

  it("sends back the pieces that lost a reader who knew nothing", () => {
    const cold = GOOD["cold-1"] as { stops: object[] };
    const stops = cold.stops.map((s, i) => (i === 2 ? { learned: "nothing", clear: "no" } : s));
    const done = upTo("recast-challenge-3", { "cold-1": { ...cold, who_wants_what: "Two friends like the sea.", my_job: "To enjoy a walk.", stops } });
    expect(openIds(done)).toEqual(["recast-frame", "recast-challenge-3"]);
    expect(promptFor(done, "recast-challenge-3")).toContain("He only heard the story");
    expect(promptFor(done, "recast-frame")).toContain("To enjoy a walk.");
    const mended = submit(submit(done, "recast-frame", { ...(GOOD.frame as object), theme: "One torn raincoat" }), "recast-challenge-3", { ...(GOOD["challenge-3"] as object), task_title: "Not forty" });
    expect(openIds(mended)).toEqual(["facts-3-2"]);
    expect(openIds(submit(mended, "facts-3-2", { claims: [] }))).toEqual(["cold-2"]);
    expect(surveyRun(run, mended).cold[0].lost).toEqual(["frame", "challenge-3"]);
    const unsettled = upTo("recast-challenge-4", { "cold-1": { ...cold, settled_by_me: "no" } });
    expect(openIds(unsettled)).toEqual(["recast-challenge-4"]);
  });

  it("sends the ending back when a cold reader settled it without ever learning what happened", () => {
    const told = GOOD["cold-1"] as { stops: object[] };
    const cold = { ...told, stops: told.stops.map((s, i) => (i === 3 ? { ...s, clear: "no" } : s)), ending: "The text doesn't say how it comes out, and I write the ending." };
    const done = upTo("recast-challenge-4", { "cold-1": cold });
    expect(openIds(done)).toEqual(["recast-challenge-4"]);
    expect(promptFor(done, "recast-challenge-4")).toContain("wore the raincoat fishing");
  });

  it("never lets the model change what a person wrote", () => {
    const own = { ...(GOOD["challenge-2"] as object), task_title: "The dog he held" };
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
    const hints = ["Go north from the boats.", "Find the basin with the low spout."];
    done = submit(done, "fix-2", { hints });
    expect(promptFor(done, "recheck-2")).toContain(hints[1]);
    const solved = surveyRun(run, submit(done, "recheck-2"));
    const rest = ["solve-1", "solve-3", "solve-4"].reduce((all, id) => submit(all, id), submit(done, "recheck-2"));
    expect(openIds(rest)).toEqual([expect.stringMatching(/^facts-2-/)]);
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
