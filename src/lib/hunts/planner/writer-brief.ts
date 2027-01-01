import type { PlannedHunt, PlannedStop, WriteSlot } from "./types";

/**
 * Everything one writer needs to write a whole planned hunt in one go
 * (docs/HUNT_WRITER.md). Writing it in one piece is deliberate: hunts put
 * together from separately written pieces came out flat and lost their story.
 */

const AUDIENCE_NAMES: Record<PlannedHunt["request"]["audience"], string> = {
  kids: "kids",
  teens: "teenagers",
  adults: "adults",
  family: "families with children",
  all: "people of any age",
};

export const HOW_TO_WRITE = `First think of four very different story ideas and pick the one you'd most want to play. Plan the whole arc before you write a word of it. Keep the other ideas and the planning to yourself.

What makes one good:
- Somebody in it wants something, and it matters to them. Make the player care about that person before you make them laugh. A small real hurt, hope or debt beats a wacky premise.
- There is one question the player wants answered from the first paragraph, small enough to say in one line. The player has a clear job.
- The places answer it. Each stop gives up one piece of evidence that only that place has, and a later stop uses it. With any stop cut, the ending wouldn't work.
- Near the end, a piece of evidence overturns what the player believed. The last stop then gives them something to decide, make or say that settles it.
- Every timeline, sum and motive holds up when a clever friend pokes at it, and the opening doesn't contradict the ending.
- Every answer can be worked out from what the player has been told or can see there. Before you finish, answer each challenge yourself using only that. If two options both fit, add the missing detail or change the question.
- If a later stop needs a number or a word from an earlier one, the earlier challenge checks it, so nobody walks on with a wrong one.
- Clues are fun to solve. They describe the place sideways, without naming it, and a clever person gets there. Plain dry wit beats rhyme. One joke beats three.
- It is specific, dry and warm. Trust the reader: don't explain jokes or sum up feelings.
- The player always knows what to do. Instructions are plain.
- The challenges feel different from each other: find it, work it out, catch the lie, do something silly together, write something. Two sums at most. The question never hands over what the player came to look at.
- There are two or three characters at most, and nothing important happens offstage.`;

export const WHAT_PLAYERS_SEE = `What a player sees, in order:
1. The description, before starting. They never see the theme or the narrative (reviewers do), so the description has to set up the story alone.
2. At each stop: the primer, if there is one. Then the clue, with the hints if they ask. There is no map and no place name, so the clue has to be solvable.
3. Once they arrive: the challenge title, the question, and the challenge hints if they ask. Nothing in the question is visible before that.`;

export const HARD_RULES = `Made-up characters can do made-up things. Real people can't be given invented feelings, quotes or deeds. Don't ask for anything a player can't see or do from where the pin is.`;

const TONE: Record<PlannedStop["sensitivity"], string | null> = {
  none: null,
  quiet_study: "people are studying here. Ask for nothing noisy.",
  respectful: "this place deserves respect. Keep the jokes off it.",
  worship: "people pray here. Keep the jokes off it.",
};

const list = (items: readonly string[]) => items.map((item) => `- ${item}`).join("\n");

function stopBrief({ file, facts, sight, avoid, ...stop }: PlannedStop): string {
  const names = [file.place, ...file.aliases].join("; ");
  return [
    `### Stop ${stop.number}: ${file.place}`,
    `- Getting here: ${stop.direction === null ? "this is the start" : `${stop.walkFromPreviousM} m ${stop.direction} from the stop before`}. Players stand here: ${stop.standAt}`,
    `- Names to keep out of the primer, clue and hints: ${names}`,
    `- Challenge type: ${file.type}${stop.onSite ? ", and it has to need the player there" : ""}`,
    `- Odd detail: ${stop.oddDetail}`,
    ...facts.map((f) => `- Fact "${f.id}": ${f.text}${f.note ? ` Careful: ${f.note}` : ""}`),
    ...(sight ? [`- To ${sight.action}: ${sight.text}${sight.note ? ` Careful: ${sight.note}` : ""}`] : []),
    ...answerLines(stop.answer),
    ...(file.safety ? [`- Safety note the app shows: ${file.safety}`] : []),
    ...avoid.map((a) => `- Avoid: ${a}`),
    ...(TONE[stop.sensitivity] ? [`- Tone: ${TONE[stop.sensitivity]}`] : []),
  ].join("\n");
}

function answerLines(answer: PlannedStop["answer"]): string[] {
  switch (answer.kind) {
    case "open":
      return [];
    case "number":
      return [`- The right answer is ${answer.value}, from fact "${answer.factId}".`];
    case "words":
      return [`- The right answer comes from fact "${answer.factId}".`];
    case "order":
      return [`- The right order: ${answer.events.map((e) => `"${e.factId}" (${e.year})`).join(", then ")}.`];
  }
}

/** A slot's place in the JSON, with its instruction where the words go. */
function blank({ field, ask }: WriteSlot, answer: PlannedStop["answer"] | null): unknown {
  switch (field) {
    case "primer":
      return { title: "A few words.", text: ask };
    case "hints":
      return [ask, "..."];
    case "challenge_hints":
      return [ask, "...", "..."];
    case "wrong_answers":
      return [ask, "..."];
    case "labels":
      return Object.fromEntries((answer?.kind === "order" ? answer.events : []).map((e, i) => [e.factId, i === 0 ? ask : "..."]));
    default:
      return ask;
  }
}

/** The file to hand back: the same keys fillPlan (fill.ts) accepts. */
export function blankWriting(plan: PlannedHunt): Record<string, unknown> {
  const fill = (slots: readonly WriteSlot[], answer: PlannedStop["answer"] | null) =>
    Object.fromEntries(slots.map((slot) => [slot.field, blank(slot, answer)]));
  return { ...fill(plan.write, null), stops: plan.stops.map((stop) => fill(stop.write, stop.answer)) };
}

export function writerBrief(plan: PlannedHunt): string {
  const { request, stops, minutes, walkM, region, callBackTo } = plan;
  const gone = plan.doNotMention.map((d) => d.name).join("; ");
  return `# Write this hunt

Write one GPS scavenger hunt for ${AUDIENCE_NAMES[request.audience]}. It is set here: ${region}. Players walk between real places: they read a clue, work out where to go, get there, and do a short challenge. It has ${stops.length} stops and takes about ${minutes} minutes, with ${walkM} m of walking. Write the WHOLE hunt yourself, in one piece, as one funny person with a point of view would write it for their friends.

${HOW_TO_WRITE}

${WHAT_PLAYERS_SEE}

## Rules

${list([...plan.rules.filter((r) => !r.includes("doNotMention")), "Use the stops below in this order, with these challenge types.", HARD_RULES])}
${gone ? `- Gone, moved or closed, so never mention: ${gone}\n` : ""}
## The stops

${stops.map(stopBrief).join("\n\n")}

The last stop brings back stops ${callBackTo.join(" and ")}.

## What to hand back

One JSON file with exactly these keys. Each instruction below is where your words go.

\`\`\`json
${JSON.stringify(blankWriting(plan), null, 2)}
\`\`\`
`;
}
