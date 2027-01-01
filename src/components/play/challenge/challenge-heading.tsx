import { questionOf } from "./types";

const TYPE_LABELS: Record<string, string> = {
  multiple_choice: "Multiple choice",
  numeric_entry: "Number",
  sorting_ordering: "Put in order",
  photo_observation: "Photo",
  sketch_draw: "Sketch",
  audio_response: "Voice answer",
  short_text: "Short answer",
  creative_writing: "Writing",
  data_collection: "Data collection",
  team_debate: "Team debate",
};

interface ChallengeHeadingProps {
  stopNumber: number;
  type: string;
  title: string;
  content: Record<string, unknown>;
}

/** The top of the challenge sheet, shared with the hunt builder's preview. */
export function ChallengeHeading({ stopNumber, type, title, content }: ChallengeHeadingProps) {
  const question = questionOf(content);
  // The question is the heading when there is one; otherwise the task title is,
  // and the input shows its own default prompt.
  const heading = question || title || "Challenge";
  const showTitleLine = !!question && !!title && title !== question;
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-bold uppercase tracking-[0.04em] text-juniper-deep">
          Stop {stopNumber} · {TYPE_LABELS[type] ?? "Challenge"}
        </span>
      </div>

      <div className="flex flex-col gap-1">
        {showTitleLine && <p className="text-base font-semibold">{title}</p>}
        <h2 className="m-0 font-[family-name:var(--font-display)] text-[26px] font-semibold leading-[1.2]">{heading}</h2>
      </div>
    </>
  );
}
