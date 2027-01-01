import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkHunt, normalizeHunt, type HuntDraft, type QualityReport } from "@/lib/hunts/quality";
import { findUnsafeText } from "@/lib/hunts/quality/safety-text";
import { placeMatcher } from "@/lib/hunts/quality/place-names";
import { UNTRIED_CHALLENGE_TYPES } from "@/lib/hunts/quality/thresholds";
import { FINDBOT_SAFETY_RULES } from "@/lib/services/findbot";
import { collegeCampusHunts, stGeorgeHunts } from "./support/seed-hunts";

type Json = Record<string, unknown>;

/** The product owner's own example of a clue they like. */
const BELLE_CLUE =
  "First sighting: Belle slipped into a big modern building where people stand very still and stare at the walls. Getting in is free. Getting her out is harder.";

const stops: Json[] = [
  {
    place: "Museum of Art", lat: 40.25, lng: -111.65, radius: 35, loc_type: "campus",
    clue: BELLE_CLUE,
    hints: ["It is near the north parking lot.", "Look for a wide plaza and tall glass doors.", "The Museum of Art."],
    task_title: "Paw print", type: "photo_observation",
    content: { question: "Belle left by the front plaza. Photograph the tallest thing she could hide behind.", correct_answer: null, hints: ["Look up.", "Try the plaza.", "Any tall object counts."] },
  },
  {
    place: "Karl G. Maeser Building", lat: 40.2515, lng: -111.65, radius: 35, loc_type: "historic",
    clue: "A groundskeeper heard bells on a collar between four stone columns. Belle likes old buildings, and this one is the oldest on the hill.",
    hints: ["Walk uphill.", "Look for columns on a pale stone front.", "The Maeser Building."],
    primer: { title: "Older than the cat", text: "Workers finished this hall in 1911. The school itself began in 1875.", items: ["Hall finished: 1911", "School began: 1875"] },
    task_title: "Cat years", type: "numeric_entry",
    content: { question: "How many years after the school began was the hall finished?", correct_answer: "36", hints: ["Both years are in the primer.", "Subtract the earlier year.", "1911 - 1875."] },
  },
  {
    place: "Harold B. Lee Library", lat: 40.2515, lng: -111.6485, radius: 40, loc_type: "campus",
    clue: "Two students swear Belle rode the elevator down, not up. Most of the library is under your feet, and she knows it.",
    hints: ["Go back toward the middle of campus.", "Find the big glass entrance with stairs going down.", "The HBLL."],
    primer: { title: "Down, not up", text: "Most of the shelves sit below ground so the lawn could stay open.", items: ["Most shelves are below ground"] },
    task_title: "Which way did she go", type: "multiple_choice",
    content: { question: "Where would Belle find most of the shelves?", options: ["Below ground", "On the roof terrace", "Across the street"], correct_answer: "Below ground", hints: ["Read the primer.", "Think about the lawn.", "Down."] },
  },
  {
    place: "Brigham Square", lat: 40.25, lng: -111.6485, radius: 35, loc_type: "campus",
    clue: "Belle is asleep on a warm bench in the open plaza, collar bells and all. The groundskeeper wants to hear how you did it.",
    hints: ["It is between the last stop and the first.", "Look for a wide plaza with benches.", "Brigham Square."],
    task_title: "Case closed", type: "short_text",
    content: { question: "Look around the plaza and tell the groundskeeper, in two sentences, why Belle stopped here after the columns and the elevator.", correct_answer: null, hints: ["Look for sun.", "Think about what she avoided.", "Any honest answer counts."] },
  },
];

const base: Json = {
  title: "Belle Is Missing",
  description: "The groundskeeper's cat walked out on Tuesday. Four people saw her, and none of them agree.",
  audience: "adults", minutes: 28, region: "Provo",
  theme: "Missing cat", narrative: "Belle wears a collar with two bells. The groundskeeper has until closing time to get her home.",
  stops,
};

function draftOf(input: unknown): HuntDraft {
  const result = normalizeHunt(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.draft;
}

/** The sample hunt with one stop changed (and its content merged), or hunt fields replaced. */
function check(stopIndex: number | null, change: Json): QualityReport {
  if (stopIndex === null) return checkHunt(draftOf({ ...base, ...change }));
  const changed = stops.map((stop, i) =>
    i === stopIndex ? { ...stop, ...change, content: { ...(stop.content as Json), ...(change.content as Json) } } : stop
  );
  return checkHunt(draftOf({ ...base, stops: changed }));
}

const hits = (report: QualityReport, rule: string) => report.findings.filter((f) => f.rule === rule);
const hitsAt = (report: QualityReport, stopIndex: number, rule: string) => hits(report, rule).filter((f) => f.stopIndex === stopIndex);
const scoreOf = (report: QualityReport, rule: string) =>
  [...report.playability.rules, ...report.personality.rules].find((r) => r.rule === rule)?.score;

describe("the sample hunt", () => {
  const report = checkHunt(draftOf(base));

  it("passes every gate and scores full marks, so each failing case below is its own cause", () => {
    expect(report.findings.filter((f) => f.severity !== "info")).toEqual([]);
    expect(report.status).toBe("pass");
    expect(report.playability.score).toBe(100);
    expect(report.personality.score).toBe(100);
  });

  it("gives the same report every time and leaves the draft alone", () => {
    const draft = draftOf(base);
    const before = structuredClone(draft);
    expect(checkHunt(draft)).toEqual(report);
    expect(draft).toEqual(before);
  });

  it("always hands the human questions to a judge", () => {
    const ids = new Set(report.needsJudge.map((q) => q.id));
    expect([...ids].sort()).toEqual(["challenge-fits", "odd-detail", "payoff", "single-answer", "stakes", "voice"]);
  });
});

describe("normalizeHunt", () => {
  it("refuses malformed input and names each problem", () => {
    const result = normalizeHunt({ title: 7, audience: "dogs", stops: [{ lat: "40", hazard_flags: ["lava"] }, 3] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const all = result.errors.join("\n");
    for (const path of ["title must be text", "audience must be one of", "stops[0].lat must be a number", "stops[0].hazard_flags", "stops[1] must be an object"]) {
      expect(all).toContain(path);
    }
  });

  it("refuses a non-object and a missing stop list", () => {
    expect(normalizeHunt([]).ok).toBe(false);
    expect(normalizeHunt(null).ok).toBe(false);
    expect(normalizeHunt({ title: "x" }).ok).toBe(false);
  });

  it("accepts a half-written hunt, which the gates then report", () => {
    const report = checkHunt(draftOf({ stops: [{}] }));
    expect(report.status).toBe("fail");
    expect(hits(report, "required-field").length).toBe(8);
    expect(hits(checkHunt(draftOf({ stops: [] })), "required-field").at(-1)?.measured).toBe("the list of stops");
  });
});

describe("gates: pin, safety note, language, challenge type", () => {
  it.each([[{ lat: 95 }], [{ lat: null }], [{ lat: 0, lng: 0 }]])("fails the pin %j", (change) => {
    expect(hits(check(1, change), "valid-pin")).toHaveLength(1);
  });

  it("fails a radius GPS cannot confirm, and accepts the smallest allowed", () => {
    expect(hits(check(1, { radius: 5 }), "valid-radius")).toHaveLength(1);
    expect(hits(check(1, { radius: 15 }), "valid-radius")).toHaveLength(0);
  });

  it("needs a safety note for a hazard flag, but not for owner's permission", () => {
    expect(hits(check(1, { hazard_flags: ["near_water"] }), "safety-note")).toHaveLength(1);
    expect(hits(check(1, { hazard_flags: ["near_water"], safety: "Stay back from the edge." }), "safety-note")).toHaveLength(0);
    expect(hits(check(1, { hazard_flags: ["permission_obtained"] }), "safety-note")).toHaveLength(0);
  });

  it("suggests, without failing, a flag on a water stop", () => {
    const report = check(1, { loc_type: "water" });
    expect(hits(report, "hazard-flag-suggested")[0].severity).toBe("info");
    expect(report.status).toBe("pass");
  });

  it("runs the app's language filter without repeating the word", () => {
    const [hit] = hits(check(2, { clue: "This shit is hard." }), "language-filter");
    expect(hit.measured).toBe("the clue (profanity)");
    expect(hits(check(2, { clue: "The class said hello." }), "language-filter")).toHaveLength(0);
  });

  it.each(UNTRIED_CHALLENGE_TYPES)("fails the untried type %s", (type) => {
    expect(hits(check(0, { type }), "untried-challenge")).toHaveLength(1);
  });
});

describe("gates: safety text", () => {
  it.each([
    ["climb_or_roof", "Climb the wall for a better view."],
    ["enter_water", "Wade out to the rock."],
    ["enter_water", "To find her, step into the fountain."],
    ["road_or_rail", "Stand in the road to line up the photo."],
    ["private_property", "Go through the back yard."],
    ["illegal", "Squeeze through the fence."],
    ["illegal", "Carve your initials in the tree."],
    ["night", "Come back after dark."],
    ["animals", "Feed the ducks."],
    ["eat_or_drink", "Taste the berries."],
    ["strangers", "Take a photo of a stranger."],
    ["strangers", "Ask someone nearby."],
    ["claims_safe", "The path is perfectly safe."],
  ])("%s: %s", (topic, text) => {
    expect(findUnsafeText(text).filter((h) => h.certain).map((h) => h.topic)).toContain(topic);
  });

  it.each([
    "Do not climb up to the letters.",
    "You'll be measuring something tall without climbing it.",
    "The trail climbs about 1,070 feet.",
    "Climb the stairs to the second floor.",
    "Do not stop to feed the ducks.",
    "Photograph it (no people in the frame).",
    "Estimate the width; do not walk across.",
    "Go through the gate to the north entrance.",
    "Drink plenty of water.",
    "This is where students go to eat lunch.",
    "Take a photo of someone on your team.",
    "Touch the bronze lion statue.",
    "Look for her name up on the wall.",
    BELLE_CLUE,
  ])("does not flag: %s", (text) => {
    expect(findUnsafeText(text)).toEqual([]);
  });

  it("still sees a request after an unrelated negative", () => {
    expect(findUnsafeText("There is no rush; climb the wall.")).toHaveLength(1);
  });

  it("fails the hunt for a certain hit and asks a reader about an uncertain one", () => {
    expect(check(0, { clue: "Climb the wall." }).status).toBe("fail");
    const unsure = check(0, { clue: "Follow the cat to a big modern building where Belle stares at one red square on the wall." });
    expect(unsure.status).toBe("needs_review");
    expect(unsure.needsJudge.some((q) => q.id === "safe-to-do")).toBe(true);
  });

  it("refuses school and daycare places but not university schools", () => {
    expect(hits(check(0, { place: "Wasatch Elementary School" }), "safety-text")).toHaveLength(1);
    expect(hits(check(0, { place: "School of Music" }), "safety-text")).toHaveLength(0);
  });

  it("covers the FindBot rules as they were on 2026-12-31 (update safety-text.ts if this fails)", () => {
    const rules = FINDBOT_SAFETY_RULES.split("\n").filter((line) => line.startsWith("- "));
    expect(rules).toHaveLength(6);
    for (const word of ["climb", "water", "roads", "rail lines", "rooftops", "private property", "school or daycare", "night", "touch, feed or follow animals", "eat or drink", "strangers", "illegal", "safe, public or open"]) {
      expect(FINDBOT_SAFETY_RULES).toContain(word);
    }
  });
});

describe("gates: one correct answer", () => {
  const options = (list: unknown, correct_answer: unknown) => check(2, { content: { options: list, correct_answer } });

  it.each([
    ["repeats an option", ["Below ground", "below ground ", "Up"], "Below ground"],
    ["leaves the answer out", ["Up", "Across"], "Below ground"],
    ["has no answer, which the app would accept as open-ended", ["Up", "Below ground"], null],
    ["has one option", ["Below ground"], "Below ground"],
    ["has two options the app grades as equal", ["5", "5.0", "6"], "5"],
  ])("fails multiple choice that %s", (_, list, answer) => {
    expect(hits(options(list, answer), "one-answer")).toHaveLength(1);
  });

  const ordering = (content: Json) => check(1, { type: "sorting_ordering", content: { correct_answer: null, ...content } });

  it("checks ordering items", () => {
    const items = ["Hall finished", "School began", "Cat arrives"];
    expect(hits(ordering({ items, correct_order: ["School began", "Hall finished", "Cat arrives"] }), "one-answer")).toHaveLength(0);
    expect(hits(ordering({ items: ["A", "a", "B"], correct_order: ["A", "a", "B"] }), "one-answer")).toHaveLength(1);
    expect(hits(ordering({ items, correct_order: ["School began", "Hall finished"] }), "one-answer")).toHaveLength(1);
    expect(hits(ordering({ items }), "one-answer")).toHaveLength(1);
  });

  it("warns about commas inside ordering items", () => {
    const items = ["Provo, Utah", "Orem", "Lehi"];
    expect(hits(ordering({ items, correct_order: items }), "ordering-commas")).toHaveLength(1);
  });

  it("fails keys nobody could type or that can never match", () => {
    expect(hits(check(1, { content: { correct_answer: "thirty-six" } }), "one-answer")).toHaveLength(1);
    expect(hits(check(0, { content: { correct_answer: "a lamp" } }), "one-answer")).toHaveLength(1);
  });

  it("checks reading questions too", () => {
    const reading_check = { enabled: true, questions: [{ question: "Where?", options: ["Up", "Down"], correct_answer: "Left" }] };
    expect(hits(check(2, { reading_check }), "one-answer")).toHaveLength(1);
  });

  it("points out a number question with no key", () => {
    expect(hits(check(1, { content: { correct_answer: null } }), "open-number")).toHaveLength(1);
  });
});

describe("gates: hints", () => {
  it("wants exactly three clue hints", () => {
    expect(hits(check(1, { hints: ["Uphill.", "The Maeser Building."] }), "clue-hint-count")).toHaveLength(1);
    expect(hits(check(1, { hints: ["a", "b", "c", "d"] }), "clue-hint-count")).toHaveLength(1);
    expect(hits(check(1, { hints: ["a", "", "c"] }), "clue-hint-count")).toHaveLength(1);
  });

  it("keeps the name out of the clue and the first two hints", () => {
    expect(hits(check(1, { clue: "Belle is at Maeser's place." }), "clue-names-place")).toHaveLength(1);
    expect(hits(check(1, { hints: ["Uphill.", "The Maeser.", "The Maeser Building."] }), "hint-names-place")).toHaveLength(1);
  });

  it("notes a primer that names the place, which players read before the clue", () => {
    const primer = { title: "Uphill", text: "The Maeser Building opened in 1911.", items: [] };
    expect(hits(check(1, { primer }), "primer-names-place").map((f) => f.severity)).toEqual(["info"]);
    expect(hits(check(1, {}), "primer-names-place")).toEqual([]);
  });

  const names = (place: string, text: string, huntTitle = "Belle Is Missing", aliases: string[] = []) =>
    placeMatcher(place, aliases, { huntTitle, region: "St. George" }).find(text) !== null;

  it.each([
    ["Harold B. Lee Library", "Meet at the HBLL."],
    ["Harold B. Lee Library", "The Lee is open."],
    ["Abraham O. Smoot Administration Building", "Students say ASB."],
    ["Museum of Art entrance", "Try the MOA."],
    ["Clock Tower", "Go to the clock tower."],
    ["The DIXIE rock (Sugarloaf)", "The rock is called the Sugarloaf."],
    ["Petrified Dunes", "Walk over the petrified dunes."],
    ["Saint George Tabernacle", "It is the Tabernacle."],
    ["East-facing view of Y Mountain", "Look at Y Mountain."],
    ["Santa Clara River at Gates Lane", "Go to the Santa Clara River."],
  ])("%s is named by: %s", (place, text) => {
    expect(names(place, text)).toBe(true);
  });

  it.each([
    ["Harold B. Lee Library", "Find the library at the center of campus."],
    ["Museum of Art", "Start at the art museum: big, modern, free to enter."],
    ["Jacob Hamblin House", "A sandstone house on Hamblin Drive."],
    ["Red Hills Desert Garden", "It is downhill along Red Hills Parkway."],
    ["Lava Tube #1", "Park at the Lava Flow trailhead."],
    ["Monte L. Bean Life Science Museum", "Count every bean in the jar."],
    ["St. George Carousel", "It is north of St. George Boulevard."],
    ["Karl G. Maeser Building", BELLE_CLUE],
  ])("%s is not named by: %s", (place, text) => {
    expect(names(place, text)).toBe(false);
  });

  it("ignores words already in the hunt's title, and honours listed aliases", () => {
    expect(names("Pioneer Park Trailhead", "The red rocks of Pioneer Park.", "Red Rock Rally: Pioneer Park")).toBe(false);
    expect(names("Pioneer Park Trailhead", "The red rocks of Pioneer Park.")).toBe(true);
    expect(names("Wilkinson Student Center", "Lunch at the Wilk.", undefined, ["Wilk"])).toBe(true);
  });

  describe("the person a place is named for", () => {
    const place = "Jane Q. Example Tower";
    const severity = (hintNumber: number, text: string, change: Json = {}) => {
      const hints = ["Walk uphill.", "Look for pale stone.", "The Example Tower."].map((h, k) => (k === hintNumber - 1 ? text : h));
      return hits(check(1, { place, hints, ...change }), "hint-names-place").map((f) => f.severity);
    };

    it.each([
      "It's named for Jane Q. Example.",
      "Jane Q. Example taught botany and hated lifts.",
      "Its namesake, Professor Example, hated lifts.",
      "It honors the Example family.",
    ])("may be in hint 2: %s", (text) => {
      expect(severity(2, text)).toEqual([]);
    });

    it.each([
      "It's the Example Tower.",
      "The Example is named for a botanist.",
      "Meet at the Jane Q. Example.",
      "Jane Q. Example Tower honors a botanist.",
      "Named for Jane Q. Example, the Example Tower has no lift.",
      "Students call it the JQET.",
    ])("does not excuse the place's name in hint 2: %s", (text) => {
      expect(severity(2, text)).toEqual(["gate"]);
    });

    it("still counts an alias, and a name with no kind of place in it", () => {
      expect(severity(2, "Named for Jane Q. Example, known as Lofty.", { aliases: ["Lofty"] })).toEqual(["gate"]);
      expect(severity(2, "The rock is called Muffinhead.", { place: "The painted rock (Muffinhead)" })).toEqual(["gate"]);
    });

    it.each(["Go inside Example.", "Example hated lifts."])("asks a reader when it can't tell: %s", (text) => {
      expect(severity(2, text)).toEqual(["info"]);
    });

    it("stays out of hint 1 and the clue", () => {
      expect(severity(1, "It's named for Jane Q. Example.")).toEqual(["gate"]);
      expect(hits(check(1, { place, clue: "Belle likes the hall named for Jane Q. Example." }), "clue-names-place")[0].severity).toBe("gate");
    });

    it("is judged the same when the hunt's title uses the word tower", () => {
      const named = stops.map((s, i) => (i === 1 ? { ...s, place, hints: ["Uphill.", "It's named for Jane Q. Example.", "The tower."] } : s));
      expect(hits(checkHunt(draftOf({ ...base, title: "Belle and the Tower", stops: named })), "hint-names-place")).toEqual([]);
    });
  });

  it("keeps the answer out of all but the last challenge hint", () => {
    expect(hits(check(1, { content: { hints: ["It is 36.", "Subtract.", "36"] } }), "hint-gives-answer")).toHaveLength(1);
    expect(hits(check(2, { content: { hints: ["It is below ground.", "Lawn.", "Down."] } }), "hint-gives-answer")).toHaveLength(1);
    expect(hits(check(1, { content: { hints: ["In 1936?", "Subtract.", "36"] } }), "hint-gives-answer")).toHaveLength(0);
  });

  it("spots an ordering answer listed in a hint", () => {
    const items = ["Cat arrives", "Hall finished", "School began"];
    const correct_order = ["School began", "Hall finished", "Cat arrives"];
    const withHint = (hint: string) =>
      hits(check(1, { type: "sorting_ordering", content: { correct_answer: null, items, correct_order, hints: [hint, "x", "y"] } }), "hint-gives-answer");
    expect(withHint("School began, hall finished, cat arrives.")).toHaveLength(1);
    expect(withHint("The hall came after the school.")).toHaveLength(0);
  });
});

describe("gates: graded facts", () => {
  const primer = (text: string, items: string[] = []) => ({ primer: { title: "Notes", text, items } });

  it("accepts a stated number and shows its working for a computed one", () => {
    expect(hits(check(1, primer("It took 36 years.")), "fact-computed")).toHaveLength(0);
    expect(hits(check(1, {}), "fact-computed")[0]).toMatchObject({ severity: "info", measured: "1911 - 1875 = 36" });
  });

  it("fails a history question with no primer, no source and no numbers to work from", () => {
    const bare = { type: "numeric_entry", content: { question: "What year was the hall founded?", correct_answer: "1936" } };
    expect(hits(check(0, bare), "fact-unsupported")).toHaveLength(1);
    const sourced = check(0, { ...bare, fact_sources: ["https://example.org/history"] });
    expect(hits(sourced, "fact-unsupported")).toHaveLength(0);
    expect(sourced.needsJudge.some((q) => q.id === "source-backs-fact")).toBe(true);
    expect(hits(sourced, "fact-unverified")[0].severity).toBe("info");
    expect(sourced.status).toBe("needs_review");
  });

  describe("with a listed source nobody has opened", () => {
    const fact_sources = ["https://example.org/history"];

    it("still passes an answer the primer confirms", () => {
      const report = check(1, { fact_sources });
      expect(hits(report, "fact-computed")).toHaveLength(1);
      expect(report.status).toBe("pass");
    });

    it("asks a reader when the primer does not confirm the answer", () => {
      const report = check(1, { fact_sources, content: { correct_answer: "41" } });
      expect(hits(report, "fact-unverified")).toHaveLength(1);
      expect(report.status).toBe("needs_review");
    });

    it("asks a reader about an answer that is only there to see, and about a reading check", () => {
      const seen = check(0, { fact_sources, type: "numeric_entry", content: { question: "How many columns are on the front?", correct_answer: "4" } });
      expect(hits(seen, "fact-on-site")).toHaveLength(1);
      expect(seen.status).toBe("needs_review");
      const reading_check = { enabled: true, questions: [{ question: "Who paid?", options: ["The mayor", "A baker"], correct_answer: "A baker" }] };
      expect(check(1, { fact_sources, reading_check }).status).toBe("needs_review");
    });

    it("still fails an order the primer's own dates contradict", () => {
      const items = ["Hall finished", "School began", "Cat arrives"];
      const order = (question: string, correct_order: string[]) =>
        check(1, {
          fact_sources,
          ...primer("", ["Hall finished: 1911", "School began: 1875", "Cat arrives: 2020"]),
          type: "sorting_ordering",
          content: { question, correct_answer: null, items, correct_order },
        });
      const wrong = order("Put these in order, earliest first.", items);
      expect(hits(wrong, "fact-contradicted")[0].severity).toBe("gate");
      expect(wrong.status).toBe("fail");
      // Without the words "earliest first", another order could be meant.
      expect(order("Put these in order.", items).status).toBe("needs_review");
      expect(order("Put these in order, latest first, not earliest first.", items).status).toBe("needs_review");
      expect(order("Put these in order, earliest first.", ["School began", "Hall finished", "Cat arrives"]).status).toBe("pass");
    });
  });

  it("does not build an answer from two numbers in earlier primers", () => {
    const report = check(3, { type: "numeric_entry", content: { question: "How many benches?", correct_answer: "36" } });
    expect(hitsAt(report, 3, "fact-computed")).toHaveLength(0);
    expect(hitsAt(report, 3, "fact-unverified")).toHaveLength(1);
  });

  it("reads '3 million' as three million, and says so when the sum is too long to follow", () => {
    const content = { question: "30 books per meter, 100 km of shelves. How many books?", options: ["300,000", "3 million"], correct_answer: "3 million", hints: [] };
    const report = check(2, { ...primer("At concert density, 4 people fit where 1 usually stands."), content });
    expect(hitsAt(report, 2, "fact-computed")).toHaveLength(0);
    expect(hitsAt(report, 2, "fact-unverified")).toHaveLength(1);
    expect(report.status).toBe("needs_review");
  });

  it("never passes a paraphrase or an answer the primer states no more clearly than a wrong option", () => {
    const paraphrase = check(2, primer("The shelves are beneath the lawn."));
    expect(hits(paraphrase, "fact-unverified")).toHaveLength(1);
    expect(paraphrase.status).toBe("needs_review");
    expect(hits(check(2, primer("Shelves could go below ground or on the roof terrace.")), "fact-unverified")).toHaveLength(1);
  });

  describe("with nothing to go on", () => {
    const asked = (question: string, i = 0) =>
      check(i, { type: "multiple_choice", content: { question, options: ["Oak", "Elm"], correct_answer: "Oak", hints: [] } });

    it.each(["Who founded the garden?", "Why did the workers leave?", "Which tree did the town originally plant?"])("fails: %s", (question) => {
      expect(hits(asked(question), "fact-unsupported")).toHaveLength(1);
    });

    it.each([
      "How many columns are on the front?",
      "What year is carved on the cornerstone?",
      "Read the plaque. Who founded the garden?",
      "Which?",
    ])("asks someone to confirm on site: %s", (question) => {
      const report = asked(question);
      expect(hits(report, "fact-unsupported")).toHaveLength(0);
      expect(hits(report, "fact-on-site")[0].severity).toBe("info");
      expect(report.status).toBe("needs_review");
      expect(report.needsJudge.find((q) => q.id === "answer-on-site")).toMatchObject({ stopIndex: 0 });
    });

    it("asks the same when only an unrelated earlier primer exists, but not about a recap", () => {
      expect(hits(asked("What tree is in front of you?", 3), "fact-on-site")).toHaveLength(1);
      expect(hits(asked("What was the cat's favorite tree?", 3), "fact-on-site")).toHaveLength(0);
    });

    it("treats an ordering the same way", () => {
      const items = ["Red bench", "Tall lamp", "Low wall"];
      const order = (question: string) => check(0, { type: "sorting_ordering", content: { question, items, correct_order: items } });
      expect(hits(order("Look around and put these in order, shortest first."), "fact-on-site")).toHaveLength(1);
      expect(hits(order("Put these in order, earliest first."), "fact-unsupported")).toHaveLength(1);
    });
  });

  it("checks an ordering against the primer's dates", () => {
    const order = (correct_order: string[]) =>
      check(1, {
        ...primer("", ["Hall finished: 1911", "School began: 1875", "Cat arrives: 2020"]),
        type: "sorting_ordering",
        content: { correct_answer: null, items: ["Hall finished", "School began", "Cat arrives"], correct_order },
      });
    expect(order(["School began", "Hall finished", "Cat arrives"]).status).toBe("pass");
    expect(hits(order(["Hall finished", "School began", "Cat arrives"]), "fact-unverified")).toHaveLength(1);
  });

  it("does not count earlier primers when stops are shuffled", () => {
    const content = { question: "When did the school begin?", correct_answer: "1875", hints: [] };
    const last = (meta: Json) =>
      checkHunt(draftOf({ ...base, meta, stops: [...stops.slice(0, 3), { ...stops[3], type: "numeric_entry", content }] }));
    expect(hits(last({}), "fact-unsupported")).toHaveLength(0);
    expect(hits(last({ shuffle_stops: true }), "fact-unsupported")).toHaveLength(1);
  });
});

describe("playability scores", () => {
  it("only suggests that half the stops need the player there", () => {
    const remote = stops.map((s) => ({
      ...s, type: "short_text", primer: undefined, content: { question: "What would Belle say about this?", correct_answer: null, hints: ["a", "b", "c"] },
    }));
    const report = checkHunt(draftOf({ ...base, stops: remote }));
    expect(scoreOf(report, "on-site-share")).toBe(0);
    expect(hits(report, "on-site-share").map((f) => f.severity)).toEqual(["score"]);
    expect(report.status).toBe("pass");
  });

  const lowers = (rule: string, report: QualityReport) => {
    expect(scoreOf(report, rule)).toBeLessThan(1);
    expect(hits(report, rule).length).toBeGreaterThan(0);
  };

  it("stop-count", () => lowers("stop-count", check(null, { stops: stops.slice(0, 2) })));
  it("walk-distance and longest-leg", () => {
    const report = check(3, { lat: 40.3 });
    lowers("walk-distance", report);
    lowers("longest-leg", report);
    expect(hits(report, "longest-leg")[0].stopIndex).toBe(3);
  });
  it("duration-honest", () => {
    lowers("duration-honest", check(null, { minutes: 90 }));
    expect(scoreOf(check(null, { minutes: null }), "duration-honest")).toBe(0);
  });
  it("backtracking", () => {
    const [a, b, c, d] = stops;
    const line = (order: Json[], lats: number[]) => order.map((s, i) => ({ ...s, lng: -111.65, lat: lats[i] }));
    lowers("backtracking", check(null, { stops: line([a, b, c, d], [40.25, 40.254, 40.251, 40.255]) }));
    expect(scoreOf(check(null, { stops: line([a, b, c, d], [40.25, 40.251, 40.252, 40.253]) }), "backtracking")).toBe(1);
  });
  it("challenge-variety", () =>
    lowers("challenge-variety", check(null, { stops: stops.map((s) => ({ ...s, type: "short_text", content: { question: "Look around. Why?" } })) })));
  it("on-site-share", () =>
    lowers("on-site-share", check(null, { stops: stops.map((s) => ({ ...s, type: "short_text", content: { question: "Why is Belle gone?" } })) })));
  it("hint-ladder", () => lowers("hint-ladder", check(1, { hints: ["Near the north museum gate.", "Uphill.", "You are close."] })));
  it("challenge-hints", () => lowers("challenge-hints", check(1, { content: { hints: ["Subtract."] } })));
  it("reading-level", () =>
    lowers("reading-level", check(1, { clue: "Administrative documentation regarding institutional architectural preservation methodologies demonstrates considerable organizational sophistication throughout successive generations of university administrators and philanthropists." })));
  it("clue-length", () => {
    lowers("clue-length", check(1, { clue: "Four stone columns." }));
    lowers("clue-length", check(1, { clue: "Belle ran past the red door. ".repeat(12) }));
  });

  it("leaves out what it cannot measure instead of guessing", () => {
    const report = check(1, { lat: null });
    expect(scoreOf(report, "walk-distance")).toBeNull();
    expect(scoreOf(report, "duration-honest")).toBeNull();
    expect(scoreOf(check(null, { meta: { shuffle_stops: true } }), "backtracking")).toBeNull();
  });
});

describe("personality scores", () => {
  const lowers = (rule: string, report: QualityReport) => {
    expect(scoreOf(report, rule)).toBeLessThan(1);
    expect(hits(report, rule).length).toBeGreaterThan(0);
  };

  it("stock-phrases", () => {
    lowers("stock-phrases", check(null, { description: "Embark on a tour of a hidden gem." }));
    expect(hits(check(null, { description: "Embark on a tour of a hidden gem." }), "stock-phrases")).toHaveLength(2);
  });
  it("clue-openings", () =>
    lowers("clue-openings", check(null, { stops: stops.map((s) => ({ ...s, clue: `Find the spot where ${s.clue}` })) })));
  it("concrete-detail is a note: a plain-worded clue may still be the funniest one", () => {
    const report = check(1, { clue: "Belle visited a free place full of animals that hold very, very still while people whisper at them." });
    const plain = check(1, { clue: "A place where everybody seems to be waiting for somebody who is never coming back again." });
    expect(hits(report, "concrete-detail")).toHaveLength(0);
    expect(hits(plain, "concrete-detail")[0].severity).toBe("info");
    expect(hits(plain, "concrete-detail")[0].fix).not.toMatch(/colou?r|material|number/);
    expect(scoreOf(plain, "concrete-detail")).toBeUndefined();
    expect(plain.status).toBe("pass");
  });
  it("story-thread", () =>
    lowers("story-thread", check(null, { theme: "Astronomy", narrative: "Planets collide.", title: "Comet Season" })));
  it("final-callback", () =>
    lowers("final-callback", check(3, {
      clue: "Finish by the yellow kiosk.", task_title: "Goodbye",
      content: { question: "Describe the kiosk.", hints: ["One.", "Two.", "Three."] },
    })));
  it.each(["Campus Scavenger Hunt", "Exploring Provo", "Provo Campus Tour", "Campus Building"])("generic-title: %s", (title) => {
    expect(scoreOf(check(null, { title }), "generic-title")).toBe(0);
  });

  it("does not move playability when the writing gets worse, or the reverse", () => {
    expect(check(null, { title: "Campus Scavenger Hunt" }).playability.score).toBe(100);
    expect(check(null, { minutes: 90 }).personality.score).toBe(100);
  });
});

/** A gate may fire only when code has established a problem. Doubts go to a reader. */
describe("doubt is not failure", () => {
  const primer = (text: string, items: string[] = []) => ({ primer: { title: "Notes", text, items } });
  const number = (question: string, correct_answer: string, hints: string[] = []) => ({ type: "numeric_entry", content: { question, correct_answer, hints } });
  const gatesAt = (report: QualityReport, i: number) => report.findings.filter((f) => f.stopIndex === i && f.severity === "gate").map((f) => f.rule);

  it.each(["The bus runs from 9:36 to 10:15.", "The coin weighs 1.36 grams.", "Shelf 1,360 or 2360.", "Room B36."])(
    "does not take 36 out of: %s",
    (hint) => {
      expect(hits(check(1, { content: { hints: [hint, "Subtract.", "36"] } }), "hint-gives-answer")).toHaveLength(0);
      expect(hitsAt(check(1, primer(hint)), 1, "fact-unverified")).toHaveLength(1);
    }
  );

  it("keeps clock times out of the sums", () => {
    const report = check(1, { ...primer("Doors open at 9:40 and at 4 p.m."), ...number("How many cats?", "36") });
    expect(hitsAt(report, 1, "fact-computed")).toHaveLength(0);
  });

  it("allows a hint to repeat a number the question already gave", () => {
    const report = check(1, { ...primer("Each row has 36 seats."), ...number("There are 36 rows. How many seats in one?", "36", ["Start from 36 rows.", "b", "c"]) });
    expect(hits(report, "hint-gives-answer")).toHaveLength(0);
  });

  it("asks a reader about a small number or a loose match in a hint", () => {
    const small = check(1, { ...primer("The cat has 2 bells."), ...number("How many bells?", "2", ["Check the 2 notes.", "b", "c"]) });
    const loose = check(2, { content: { hints: ["Is the ground above or below you?", "Lawn.", "Down."] } });
    for (const report of [small, loose]) {
      expect(hits(report, "hint-gives-answer").map((f) => f.severity)).toEqual(["info"]);
      expect(report.needsJudge.some((q) => q.id === "hint-leaks")).toBe(true);
      expect(report.status).toBe("needs_review");
    }
  });

  it("leaves a two-step sum to a reader", () => {
    const report = check(1, { ...primer("A bell sells for $5.00 and costs $2.75 to make."), ...number("What is the profit on 20 bells, in dollars?", "45") });
    expect(gatesAt(report, 1)).toEqual([]);
    expect(hitsAt(report, 1, "fact-unverified")).toHaveLength(1);
  });

  it("reads spelled-out numbers, and leaves an implied one to a reader", () => {
    const question = number("What year did the bell go up?", "1980");
    const spelled = check(1, { ...primer("The bell went up one hundred years after 1880."), ...question });
    expect(hitsAt(spelled, 1, "fact-computed")).toHaveLength(1);
    expect(hitsAt(check(1, { ...primer("The bell went up for the centennial of 1880."), ...question }), 1, "fact-unverified")).toHaveLength(1);
    const ages = check(1, { ...primer("The oldest cat lived thirty-six years."), ...number("How old?", "36") });
    expect(hitsAt(ages, 1, "fact-unverified")).toHaveLength(0);
  });

  it("reads '<number> <direction>' as a street", () => {
    const at = (clue: string) => check(1, { place: "Lantern on Seventh", clue });
    expect(hits(at("Belle crossed to the brick shop on Seventh East, bells ringing."), "clue-names-place")).toHaveLength(0);
    expect(hits(at("Belle crossed to the brick shop at 700 East and seventh south."), "clue-names-place")).toHaveLength(0);
    expect(hits(at("Belle likes the Seventh best, bells ringing."), "clue-names-place")).toHaveLength(1);
    expect(hits(check(1, { place: "Main Street Bakery", clue: "Belle ate at the Main Street Bakery." }), "clue-names-place")).toHaveLength(1);
  });

  it("asks a reader when a name word merely opens a sentence", () => {
    const report = check(1, { place: "Sunset Terrace", clue: "Sunset turns the four stone columns pink, and Belle sits there with her bells." });
    expect(hits(report, "clue-names-place").map((f) => f.severity)).toEqual(["info"]);
    expect(report.needsJudge.some((q) => q.id === "names-place")).toBe(true);
  });

  describe("ordering", () => {
    const correct_order = ["Comb the cat", "Fasten the collar", "Ring the bell"];
    const order = (change: Json) =>
      check(1, { ...change, type: "sorting_ordering", content: { correct_answer: null, items: [...correct_order].reverse(), correct_order, hints: [] } });

    it.each([
      ["listed steps", primer("", ["Comb the cat", "Fasten the collar", "Ring the bell"])],
      ["sentences", primer("Comb the cat. Fasten the collar snugly. Ring the bell twice.")],
      ["one sentence", primer("Comb the cat, then fasten the collar, then ring the bell.")],
      ["clock times", primer("", ["Ring the bell: 1:15 p.m.", "Comb the cat: 10:45 a.m.", "Fasten the collar: 11:30 to 11:40 a.m."])],
    ])("accepts %s in the right order", (_, change) => {
      expect(order(change).status).toBe("pass");
    });

    it.each([
      ["listed steps", primer("", ["Ring the bell", "Comb the cat", "Fasten the collar"])],
      ["clock times", primer("", ["Comb the cat: 2:00 p.m.", "Fasten the collar: 11:30 a.m.", "Ring the bell: 1:15 p.m."])],
    ])("says so when %s contradict the order", (_, change) => {
      expect(String(hitsAt(order(change), 1, "fact-unverified")[0].measured)).toMatch(/not|different/);
    });
  });

  it("follows the app's grader on letter case, and leaves long typed answers to a reader", () => {
    expect(hits(check(2, { content: { correct_answer: "below ground" } }), "one-answer")).toHaveLength(0);
    const typed = check(3, { content: { correct_answer: "the bench was warm" } });
    expect(hits(typed, "one-answer")).toHaveLength(0);
    expect(typed.needsJudge.some((q) => q.id === "typed-answer")).toBe(true);
  });

  it.each([
    "Belle is safe at last.",
    "The night guard used to walk the halls at night.",
    "Trains run along the tracks below.",
    "Goats jump over the fence in the mural.",
    "Find the photo of people holding hands.",
    "Swans step into the pond at noon.",
    "Climb the hill to the pale stone hall.",
    "Touch the brass duck.",
    "Start with the man in the dark coat.",
  ])("never fails a hunt for: %s", (text) => {
    expect(findUnsafeText(text).filter((h) => h.certain)).toEqual([]);
  });

  it("does not fail a former school", () => {
    expect(hits(check(0, { place: "Old Lincoln High School" }), "safety-text")[0].severity).toBe("info");
  });
});

/**
 * Gate failures in the hunts already written, each looked at by hand. A change
 * here means a rule changed its mind about real content: check which is right.
 */
describe("the seed hunts", () => {
  const gateFailures = (hunt: Json) => {
    const report = checkHunt(draftOf(hunt));
    return report.findings.filter((f) => f.severity === "gate").map((f) => `${(f.stopIndex ?? -1) + 1} ${f.rule}`);
  };

  it("reads all ten hunts", () => {
    expect(stGeorgeHunts()).toHaveLength(6);
    expect(collegeCampusHunts().map((h) => (h.stops as Json[]).length)).toEqual([5, 5, 5, 5]);
  });

  it("St. George: only untried challenge types and real slips fail", () => {
    expect(Object.fromEntries(stGeorgeHunts().map((h) => [h.title, gateFailures(h)]))).toEqual({
      "Dixie's Pioneer Core": [],
      "Red Rock Rally: Pioneer Park": [
        "3 safety-text", "2 untried-challenge", "3 hint-names-place", "4 untried-challenge", "5 untried-challenge",
      ],
      "Main Street Sketchbook": [
        "1 untried-challenge", "1 clue-names-place", "2 untried-challenge", "3 hint-names-place", "4 untried-challenge",
      ],
      "Snow Canyon: Lava Meets Sandstone": ["1 untried-challenge", "3 untried-challenge"],
      "Trailblazer Trek: Utah Tech University": ["2 hint-names-place", "3 untried-challenge", "5 untried-challenge"],
      "Santa Clara: Flood and Stone": ["2 clue-names-place", "5 untried-challenge"],
    });
  });

  it("college campus: no gate fails", () => {
    expect(collegeCampusHunts().flatMap(gateFailures)).toEqual([]);
  });
});

describe("scripts/check-hunt-quality.mjs", () => {
  const run = (json: string, ...flags: string[]) => {
    const dir = mkdtempSync(path.join(tmpdir(), "hunt-quality-"));
    try {
      const file = path.join(dir, "hunts.json");
      writeFileSync(file, json);
      return spawnSync(process.execPath, [path.resolve("scripts/check-hunt-quality.mjs"), file, ...flags], { encoding: "utf8" });
    } finally {
      rmSync(dir, { recursive: true });
    }
  };

  it("exits 0 when no gate fails, 1 when one does and 2 on bad input", () => {
    const good = run(JSON.stringify({ hunts: [base] }), "--json");
    expect(good.stderr).toBe("");
    expect(good.status).toBe(0);
    expect(JSON.parse(good.stdout)).toEqual([checkHunt(draftOf(base))]);

    const bad = run(JSON.stringify([base, { ...base, title: "" }]));
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain("[required-field] (the title)");

    // The same question is asked at every stop, but a reader needs to see it once.
    expect(bad.stdout.match(/\[odd-detail\]/g)).toHaveLength(2);
    expect(bad.stdout).toContain("Stops 1, 2, 3, 4 [odd-detail]");

    const malformed = run(JSON.stringify({ ...base, minutes: "28" }));
    expect(malformed.status).toBe(2);
    expect(malformed.stderr).toContain("Hunt 1: minutes must be a number");
  }, 60_000);
});
