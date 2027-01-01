import type { Place, PlacePack } from "@/lib/hunts/places/place-pack";

/**
 * An invented pack of four places in the open ocean, and a good answer for
 * every piece of a hunt planned from it. No model is needed to run the writer.
 */

const URL = "https://example.com/port-quillory";
const CHECKED = "2026-12-01";

interface Spot {
  id: string;
  name: string;
  kind: Place["kind"];
  standAt: string;
  facts: Array<[id: string, text: string]>;
  odd: [text: string, basedOn: string];
  sight: string;
}

const SPOTS: Spot[] = [
  {
    id: "ferry-office", name: "Quillory Ferry Office", kind: "building", standAt: "On the quay by the ticket window",
    facts: [["fast-clock", "The clerk kept the office clock nine minutes fast so that nobody would miss the last boat."]],
    odd: ["This clock has been wrong on purpose since the day it was hung.", "fast-clock"], sight: "The clock over the ticket window",
  },
  {
    id: "marrowby-pump", name: "Marrowby Pump", kind: "monument", standAt: "On the paved side of the basin",
    facts: [["dog-spout", "The pump has a low spout for dogs. The mayor's terrier was the first to drink from it."]],
    odd: ["Somebody gave the dogs a spout of their own.", "dog-spout"], sight: "The low spout for dogs",
  },
  {
    id: "orla-steps", name: "Saint Orla's Steps", kind: "monument", standAt: "At the foot of the steps",
    facts: [["missing-step", "The mason was paid for forty steps and built thirty-nine. He never gave the money back."]],
    odd: ["One step was paid for and never built.", "missing-step"], sight: "The bottom step, where the mason cut his initials",
  },
  {
    id: "net-loft", name: "Harrow Net Loft", kind: "building", standAt: "On the slipway side, by the big doors",
    facts: [["wedding-net", "The Harrow family mended nets here, and once sewed a wedding veil out of one."]],
    odd: ["A bride walked out of here wearing a fishing net.", "wedding-net"], sight: "The hook where the veil was hung",
  },
];

const place = ({ id, name, kind, standAt, facts, odd, sight }: Spot, i: number): Place => ({
  id, name, aliases: [], namedFor: null, kind, cluster: "harbor",
  pin: {
    lat: -48.8767 + i * 0.0018, lng: -123.3933, radiusM: 30, status: "walked", walkedOn: CHECKED, standAt,
    source: { name: "Invented", ref: "none", url: URL },
    crossChecks: [{ source: "Invented too", url: URL, method: "description", compared: "The spot", disagreementM: null }],
  },
  access: { setting: "outdoors", hours: null, sensitivity: "none", avoid: ["The slipway"], hazardFlags: [], notes: "Open quay." },
  facts: facts.map(([factId, text]) => ({ id: factId, text, sources: [URL], checked: CHECKED, confidence: "high" })),
  oddDetails: [{ text: odd[0], basedOn: [odd[1]] }],
  visibleThings: [{ text: sight, action: "see", sources: [URL], checked: CHECKED, needsWalk: true }],
});

export const quilloryPack: PlacePack = {
  schemaVersion: 1, id: "port-quillory", name: "Port Quillory", audience: "Nobody: it is invented", updated: CHECKED,
  bounds: { south: -48.9, west: -123.4, north: -48.8, east: -123.3 },
  attribution: [{ source: "Invented", text: "Invented places", license: "None", url: URL }],
  doNotUse: [{ name: "Old Lighthouse", reason: "It fell down.", sources: [URL], checked: CHECKED }],
  places: SPOTS.map(place),
};

/** Four stops in the pack's own order: photo, multiple choice, short text, creative writing. */
export const QUILLORY_REQUEST = { seed: 10, stops: 4, minutes: 31, audience: "adults", start: "ferry-office", exclude: [], include: [] } as const;

const premise = (narrator: string, ending: string) => ({
  narrator,
  voice: "Starts in the middle and apologizes for it.",
  wants: "To get a borrowed raincoat back to her sister before supper.",
  stakes: "Her sister gets the good chair at Christmas for good.",
  running_thing: "The raincoat, which is getting worse.",
  ending,
});

/** Answers that pass every check at the first try. */
export const GOOD: Record<string, unknown> = {
  premises: {
    premises: [
      premise("Colleen, 61, who once drove a bread van", "Colleen hangs the raincoat on the veil hook and says the clock made her late."),
      premise("Gordy, 34, who is allergic to wool", "Gordy blames the mason for the missing step and hides the raincoat under the net."),
      premise("Luz, 48, who collects bus tickets", "Luz pays for the step nobody built and gives the terrier the raincoat."),
    ],
  },
  pick: { pick: 1, why: "Colleen has a van and a grudge. The other two only have a coat." },
  voice: {
    samples: [
      "I'm not saying my sister counts the spoons, but I've seen her lips move.",
      "The van smelled of rolls for a year after I sold it.",
      "Anyway. Shoes.",
      "He said it was a small dent, and he said it from across the street.",
    ],
    would_say: ["hand on heart", "don't write that down", "for my sins", "I'll be brief", "that's between us"],
    would_never_say: ["marvel", "heritage", "delight", "curated", "timeless"],
    habit: "Takes back half of what she said, but only when it makes her look bad.",
  },
  beats: {
    beats: [
      { means: "The fast clock leaves Colleen nine minutes fewer than she told her sister.", now: "She goes through the raincoat for the bus ticket, to see when she really set off." },
      { means: "The dogs' spout reminds her that it was her own terrier who tore the raincoat.", now: "She stops blaming the cleaner and starts blaming the dog." },
      { means: "The mason was paid for a step he never built, and she took money for cleaning she never had done.", now: "She owns up to the lunch." },
      { means: "A veil once hung here that had been a net, so a rip can be got away with.", now: "She hangs up the raincoat and the bus ticket falls out. It proves her sister wore it last." },
    ],
    planted: { thing: "bus ticket", stop: 1, payoff: "The bus ticket is in her sister's name, so her sister tore the coat first." },
  },
  frame: {
    title: "The Borrowed Raincoat",
    description: "Colleen borrowed her sister's raincoat and it has to go back today. It has a rip in it that she can't explain.",
    theme: "A ruined raincoat",
    narrative: "I need this raincoat back on my sister's hook before supper, and I'd go myself, only she knows my walk. If she sees the rip first I lose the good chair.",
  },
  "clue-1": {
    clue: "I told my sister I'd be quick with the raincoat. Then I looked up at a clock that somebody set nine minutes fast so folk would catch their boat, and now I'm late twice.",
    hints: ["Start where people used to buy a seat on the water.", "Look over the ticket window for a clock you shouldn't trust."],
  },
  "challenge-1": {
    task_title: "Proof I was early",
    question: "Take a photo of the clock over the ticket window, with your own watch or phone in the picture. I'm sending it to my sister. If you find a bus ticket in the pocket, leave it.",
    challenge_hints: ["You want both times in one picture.", "Hold your phone or watch up so the clock sits behind it.", "Any picture with both times will do."],
  },
  "clue-2": {
    clue: "About the rip. My own dog did it, and he's not sorry. Find where the dogs got their own place to drink, because I want to know who spoiled them first.",
    hints: ["Walk north from the boats for about 4 minutes.", "There's a basin with a paved side, and one spout set low."],
  },
  "challenge-2": {
    primer: { title: "Who drank first", text: "The mayor's terrier was the first to drink from the low spout. Mine thinks he's related." },
    task_title: "Blame the right dog",
    question: "I'm writing a note to my sister about bad examples. Whose dog do I blame for starting it?",
    correct_answer: "The mayor's terrier",
    wrong_answers: ["The clerk's spaniel", "The mason's old hound"],
    challenge_hints: ["It's in what you just read.", "Think of who runs a town.", "He was elected, and he had a terrier."],
  },
  "clue-3": {
    clue: "Hand on heart, she paid me to have that coat cleaned and I bought lunch. A mason in this town took money for forty and delivered thirty-nine. Go and stand at the foot of his work.",
    hints: ["Keep going north for about 4 minutes.", "You're after a flight of steps that is one short."],
  },
  "challenge-3": {
    task_title: "A word with the mason",
    question: "Look at the bottom step, where the mason cut his initials. Tell me in a sentence or two how you'd own up to the missing step, looking at that. I may borrow it for the coat money.",
    challenge_hints: ["Find the letters first.", "He signed it, so he wasn't hiding.", "Say what he owes and who to."],
  },
  "clue-4": {
    clue: "Last one, and I'm bringing the raincoat. A bride once left this building in something meant for herring, sewn by the family who mended it. If they could make that look decent, I've got a chance.",
    hints: ["It's north again, about 4 minutes.", "Look for the big doors on the slipway side."],
  },
  "challenge-4": {
    task_title: "The note in the pocket",
    question: "I've hung the raincoat on the hook where the veil was, and a bus ticket fell out with my sister's name on it. She wore it last. Write her the note I should leave with it, in my voice. Mention the clock or the dog if it helps me.",
    challenge_hints: ["She did it first. How loudly do I say so?", "Three lines is plenty.", "Start with the bus ticket and end with the chair."],
  },
  "facts-1": { claims: [] },
  "facts-2": { claims: [] },
  "facts-3": { claims: [] },
  "facts-4": { claims: [] },
  "judge-1": {
    liveliest: 4,
    flattest: 2,
    line: "Mine thinks he's related.",
    why: "It sits there after the fact.",
    suggestion: "Let her admit something the dog has done.",
  },
  "rewrite-1": {
    primer: { title: "Who drank first", text: "The mayor's terrier was the first to drink from the low spout. Mine drinks out of the bath and I've told nobody until now." },
    task_title: "Blame the right dog",
    question: "I'm writing a note to my sister about bad examples. Whose dog do I blame for starting it?",
    correct_answer: "The mayor's terrier",
    wrong_answers: ["The clerk's spaniel", "The mason's old hound"],
    challenge_hints: ["It's in what you just read.", "Think of who runs a town.", "He was elected, and he had a terrier."],
  },
  "compare-1": { pick: "X", why: "It has the bath in it." },
  "judge-2": {
    liveliest: 4,
    flattest: 3,
    line: "Go and stand at the foot of his work.",
    why: "It only gives an order.",
    suggestion: "Let her say what she would do there.",
  },
  "rewrite-2": {
    clue: "Hand on heart, she paid me to have that coat cleaned and I bought lunch. A mason in this town took money for forty and delivered thirty-nine. I'd like his nerve. Go and see how he signed it.",
    hints: ["Keep going north for about 4 minutes.", "You're after a flight of steps that is one short."],
  },
  "compare-2": { pick: "Y", why: "I'd like his nerve." },
};

export const solveAnswer = (place: string, sure = "likely") => ({ place, sure, because: "The clue says so." });
