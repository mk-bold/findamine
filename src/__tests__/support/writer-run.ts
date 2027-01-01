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

const premise = (narrator: string, other: string, line: string) => ({
  line, narrator, other,
  voice: "Starts in the middle and apologizes for it.",
  object: "a borrowed raincoat",
  truth: `${other.split(",")[0]} wore the raincoat fishing and tore it there.`,
  last_act: "The player writes the true story of the raincoat, and that decides whether it is ever lent again.",
});

/** Answers that pass every check at the first try. */
export const GOOD: Record<string, unknown> = {
  premises: {
    premises: [
      premise(
        "Colleen, a landlord", "Gordy, her tenant",
        "Colleen lent Gordy a raincoat and it came back torn, and he swears he spent Friday on this route, so you check his story at each place he names and write down what really happened."
      ),
      premise("Hal, a piano teacher", "Joy, his sister", "Hal and Joy both say the raincoat is theirs, so you look at what each of them claims about these places and rule who gets it."),
      premise("Norma, a pharmacist", "Kip, her old roommate", "Kip left Norma a letter with four gaps in it and a raincoat, so you fill one gap at each place and write the last line for her."),
    ],
  },
  pick: { pick: 1, why: "You check a story at the places in it. The other two could be set anywhere." },
  voice: {
    samples: [
      "I'm not saying the queue was slow, but I saw a man finish his knitting in it.",
      "That chair has had it in for me since spring.",
      "Anyway. Rain.",
      "He said it was a small dent, and he said it from across the street.",
    ],
    habit: "Takes back half of what she said, but only when it makes her look bad.",
  },
  beats: {
    beats: [
      {
        fact: "The clock runs nine minutes fast.",
        said: "Gordy says he set his watch by the office clock, and had the raincoat on.",
        shows: "The office clock runs nine minutes fast, so nobody who set a watch by it was on time. That part is made up.",
        so: "He says his dog drank at a pump next, and the spout for dogs can show whether that is possible.",
      },
      {
        fact: "One spout is set low for dogs.",
        said: "Gordy says he put the raincoat down at the pump and lifted his dog up to drink.",
        shows: "The pump has a low spout for dogs, so nobody had to lift one. He never saw the pump.",
        so: "He says he counted forty steps after that, and the steps can show whether he did.",
      },
      {
        fact: "The mason was paid for forty steps and built thirty-nine.",
        said: "Gordy says he climbed the steps in the raincoat and counted all forty.",
        shows: "The mason was paid for forty steps and built thirty-nine, so he never counted them. He only heard the story.",
        so: "He says the raincoat was mended where nets were mended, and the loft can show whether anybody sewed there.",
      },
      {
        fact: "The family sewed a veil out of a net.",
        said: "Gordy says the family at the loft sewed up the raincoat.",
        shows: "The family at the loft sewed a veil out of a net, so the mending is true. The rest was to hide that Gordy wore the raincoat fishing and tore it.",
        so: "The player writes what really happened to the raincoat, and that settles whether Colleen lends Gordy anything again.",
      },
    ],
  },
  outline: { retell: "Gordy tore a borrowed raincoat and made up a day. Each place shows one part is wrong, and the player writes the true version.", breaks: [] },
  frame: {
    title: "The Borrowed Raincoat",
    description: "Colleen lent Gordy a raincoat and it came back torn. He swears he spent Friday on this route. You check his story at each place he names, then write down what really happened.",
    theme: "A torn raincoat",
    narrative: "I want to believe Gordy, mostly because I want my raincoat. Go and look at his Friday for me.",
  },
  "clue-1": {
    clue: "Gordy's Friday starts where people used to buy a seat on the water. He set his watch by the clock there, he says. I'd look at that clock before I trusted anybody's watch.",
    hints: ["Start where the tickets were sold.", "Look over the ticket window for a clock."],
  },
  "challenge-1": {
    task_title: "Gordy's watch",
    question: "Take a photo of the clock over the ticket window with your own phone or watch beside it. That clock was nine minutes fast on purpose, so nobody who set a watch by it was on time. Gordy made that part up.",
    challenge_hints: ["You want both times in one picture.", "Hold your phone up so the clock sits behind it.", "Any picture with both times will do."],
  },
  "clue-2": {
    clue: "So he wasn't on time. He says he stopped next so his dog could drink, and had to hold it up to the water. Find the place where the dogs were given their own way to drink.",
    hints: ["Walk north from the boats for about 4 minutes.", "There's a basin with a paved side, and one spout set low."],
  },
  "challenge-2": {
    primer: { title: "Who it was built for", text: "They gave the pump a low spout, just for dogs. The mayor's terrier had the first drink, and I have that on good authority." },
    task_title: "Held up to drink",
    question: "Gordy says he had to hold his dog up to drink here. What does that tell you?",
    correct_answer: "He never saw this pump",
    wrong_answers: ["His dog belongs to the mayor", "Only a terrier could drink here"],
    challenge_hints: ["Picture him doing it.", "Ask how far off the ground the water is.", "Somebody who had been here wouldn't say that."],
  },
  "clue-3": {
    clue: "That's another part he made up. Next he counted forty of something, he says, and he was very sure of the forty. A mason was paid for that many and kept quiet about it. Go and stand at the foot of his work.",
    hints: ["Keep going north for about 4 minutes.", "You're after a flight of steps that is one short."],
  },
  "challenge-3": {
    task_title: "Forty, he says",
    question: "Look at the bottom step, where the mason cut his initials, and tell me in a sentence what you'd ask Gordy about it. There are thirty-nine steps here, not forty. He heard the story and never counted.",
    challenge_hints: ["Find the letters first.", "Somebody who had stood here would know them.", "Ask him what is cut into the bottom step."],
  },
  "clue-4": {
    clue: "He never counted anything. One part is left: he says the raincoat was torn when he got it, and mended by people who mended nets. A bride once left that building wearing their work.",
    hints: ["It's north again, about 4 minutes.", "Look for the big doors on the slipway side."],
  },
  "challenge-4": {
    task_title: "What really happened",
    question: "Write the true story of Gordy and the raincoat, in three or four sentences. They sewed a veil out of a net here, so the mending could be true. The clock and the forty steps were not. He wore it fishing and tore it there, and he hasn't told me. I'll lend to him again or I won't, going by you.",
    challenge_hints: ["Start with what you know he made up.", "Say what he did with Friday instead.", "End with whether he gets to borrow anything again."],
  },
  "facts-1": { claims: [] },
  "facts-2": { claims: [] },
  "facts-3": { claims: [] },
  "facts-4": { claims: [] },
  "quiz-2": { pick: "He never saw this pump", because: "The spout is low, so nobody lifts a dog.", also_right: [] },
  judge: {
    liveliest: 4,
    flattest: 2,
    line: "The mayor's terrier had the first drink, and I have that on good authority.",
    why: "It could be said of anything.",
    suggestion: "Let her admit something about dogs.",
  },
  rewrite: {
    primer: { title: "Who it was built for", text: "They gave the pump a low spout, just for dogs. The mayor's terrier had the first drink. I don't keep a dog, because I've met dogs." },
    task_title: "Held up to drink",
    question: "Gordy says he had to hold his dog up to drink here. What does that tell you?",
    correct_answer: "He never saw this pump",
    wrong_answers: ["His dog belongs to the mayor", "Only a terrier could drink here"],
    challenge_hints: ["Picture him doing it.", "Ask how far off the ground the water is.", "Somebody who had been here wouldn't say that."],
  },
  compare: { pick: "X", why: "She has met dogs." },
  "cold-1": {
    who_wants_what: "Colleen wants to know how Gordy tore her raincoat.",
    my_job: "Check his story at each place and write what really happened.",
    stops: [
      { learned: "The clock is fast, so Gordy wasn't on time.", clear: "yes" },
      { learned: "The dogs have a low spout, so he never saw the pump.", clear: "yes" },
      { learned: "There are thirty-nine steps, so Gordy didn't count them.", clear: "yes" },
      { learned: "The family sewed a veil from a net, so the mending may be true.", clear: "yes" },
    ],
    ending: "Gordy wore it fishing and tore it, and I write that and Colleen goes by it.",
    settled_by_me: "yes",
  },
};
GOOD["facts-2-2"] = { claims: [] };
GOOD["quiz-2-2"] = GOOD["quiz-2"];
GOOD["cold-2"] = GOOD["cold-1"];

export const solveAnswer = (place: string, sure = "likely") => ({ place, sure, because: "The clue says so." });
