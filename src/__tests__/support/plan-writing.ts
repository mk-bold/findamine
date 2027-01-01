import type { HuntWriting, PlannedHunt, PlannedStop, StopWriting } from "@/lib/hunts/planner";

/** Fills a plan's slots with invented text, standing in for the writer. */

const LABELS = ["Red kite", "Blue lantern", "Green kettle", "Yellow boot", "Silver spoon"];

function answerWriting({ answer, facts }: PlannedStop): Partial<StopWriting> {
  if (answer.kind === "open") return {};
  if (answer.kind === "order") {
    return {
      primer: { title: "Wren's diary", text: "Wren pinned these to the wall and forgot which came first." },
      labels: Object.fromEntries(answer.events.map((e, i) => [e.factId, LABELS[i]])),
    };
  }
  const fact = facts.find((f) => f.id === answer.factId)!.text;
  const primer = { title: "Wren's diary", text: fact };
  return answer.kind === "number"
    ? { primer, unit: "things" }
    : { primer, correct_answer: fact.split(" ").slice(0, 6).join(" ").replace(/[.,]$/, ""), wrong_answers: ["Purple umbrella", "Sleepy walrus"] };
}

const QUESTIONS: Record<PlannedStop["file"]["type"], string> = {
  multiple_choice: "Which line did Wren underline twice?",
  numeric_entry: "How many did Wren write down?",
  sorting_ordering: "Put Wren's keepsakes in order, earliest first.",
  photo_observation: "Look at what Wren drew. Photograph the part she got wrong.",
  short_text: "Look at what Wren drew. Tell her in one sentence what she missed.",
  creative_writing: "Write Wren a short reply about her missing button.",
};

export function inventedWriting(plan: PlannedHunt): HuntWriting {
  return {
    title: "Wren's Missing Button",
    description: "Wren lost a brass button and has until supper to find it.",
    theme: "A lost button",
    narrative: "Wren's coat has one brass button left. Without the other, her brother won't know her at the train.",
    stops: plan.stops.map((stop) => ({
      clue: `Wren dropped a brass button near here on lap ${stop.number}, and swears a gray cat watched her do it.`,
      hints: ["Follow the way Wren was facing.", "Watch for a gray cat with one white paw."],
      task_title: `Wren's note ${stop.number}`,
      question: QUESTIONS[stop.file.type],
      challenge_hints: ["Take your time.", "Wren wrote it down.", "Read her note once more."],
      ...answerWriting(stop),
    })),
  };
}
