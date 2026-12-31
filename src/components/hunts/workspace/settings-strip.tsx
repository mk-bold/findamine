"use client";

import Link from "next/link";
import type { HuntFields } from "@/lib/hunts/workspace/types";
import type { PlayMode } from "@/lib/types/enums";
import { ChoiceGroup, Field, fieldId, INPUT_CLASS, NumberInput } from "./fields";

const AUDIENCES = [
  { value: "adults", label: "Adults" },
  { value: "teens", label: "Teens" },
  { value: "family", label: "Families" },
  { value: "kids", label: "Kids" },
  { value: "all", label: "Everyone" },
] as const;
const CLUE_ORDER_LABELS = { fixed_order: "In order", random_order: "Shuffled", all_at_once: "All at once" } as const;
const MAP_HELP = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
] as const;
const MAP_HELP_NOTES = {
  easy: "Players get a map with the stop on it and a hot/cold meter.",
  medium: "Players get the hot/cold meter, but no map.",
  hard: "Players get the clue and nothing else.",
} as const;
const NAMES = [
  { value: "codename_assigned", label: "Random codenames" },
  { value: "codename_chosen", label: "Chosen names" },
  { value: "real_name", label: "Real names" },
] as const;
const TEAM_MODES: ReadonlyArray<{ value: PlayMode; label: string }> = [
  { value: "team_self_select", label: "Teams they pick" },
  { value: "team_random", label: "Random teams" },
  { value: "team_assigned", label: "Teams you assign" },
];

interface SettingsStripProps {
  huntId: string;
  hunt: HuntFields;
  /** Clue order and map help can't change once the hunt has been played. */
  locked: boolean;
  onChange: (change: Partial<HuntFields>, group?: string) => void;
}

export function SettingsStrip({ huntId, hunt, locked, onChange }: SettingsStripProps) {
  const playModes: ReadonlyArray<{ value: PlayMode; label: string }> = [{ value: "solo", label: "Solo" }, ...TEAM_MODES];
  // Modes only other tools set are shown so the strip never misreports a hunt.
  const shownModes = playModes.some((m) => m.value === hunt.playMode) ? playModes : [...playModes, { value: hunt.playMode, label: "Other teams" }];
  const clueOrders = (["fixed_order", "random_order", "all_at_once", ...(hunt.clueDelivery === "assigned_order" ? (["assigned_order"] as const) : [])] as const).map(
    (value) => ({ value, label: value === "assigned_order" ? "Orders you set" : CLUE_ORDER_LABELS[value] })
  );
  const lockNote = locked ? "Locked, because this hunt has been played." : undefined;

  return (
    <section id="workspace-settings" aria-label="Settings" className="flex flex-col gap-5 border-b border-themed-border bg-themed-bg px-5 py-5">
      <div className="flex flex-wrap gap-x-8 gap-y-5">
        <ChoiceGroup label="Who is it for?" value={hunt.audience} options={AUDIENCES} onChange={(audience) => onChange({ audience })} />
        <ChoiceGroup label="How do they play?" value={hunt.playMode} options={shownModes} onChange={(playMode) => onChange({ playMode })} />
        <ChoiceGroup label="Clue order" value={hunt.clueDelivery} options={clueOrders} disabled={locked} note={lockNote} onChange={(clueDelivery) => onChange({ clueDelivery })} />
        <ChoiceGroup label="Map help" value={hunt.navigationHelp} options={MAP_HELP} disabled={locked} note={lockNote ?? MAP_HELP_NOTES[hunt.navigationHelp]} onChange={(navigationHelp) => onChange({ navigationHelp })} />
        <ChoiceGroup label="Player names" value={hunt.identityMode} options={NAMES} onChange={(identityMode) => onChange({ identityMode })} />
      </div>
      <div className="flex flex-wrap items-start gap-x-8 gap-y-5">
        <div className="min-w-0 flex-1 basis-80 lg:max-w-2xl">
          <Field id={fieldId("description")} label="Description">
            <textarea
              id={fieldId("description")}
              rows={2}
              value={hunt.description}
              placeholder="What players read before they start"
              onChange={(e) => onChange({ description: e.target.value }, "hunt:description")}
              className={INPUT_CLASS}
            />
          </Field>
        </div>
        <Field id="workspace-minutes" label="Minutes to finish">
          <NumberInput id="workspace-minutes" value={hunt.minutes} onChange={(minutes) => onChange({ minutes: minutes === null ? null : Math.max(1, Math.round(minutes)) }, "hunt:minutes")} className="max-w-32" />
        </Field>
      </div>
      <p className="m-0 text-sm text-themed-muted">
        Cover photo, scoring, schedule and daylight rules are on the{" "}
        <Link href={`/dashboard/hunts/${huntId}`} className="font-semibold text-link underline">hunt page</Link>.
      </p>
    </section>
  );
}
