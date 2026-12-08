"use client";

import { useId } from "react";
import { Check, Palette } from "lucide-react";
import { useAgeBand } from "@/lib/themes/age-band-provider";
import { LOOK_FAMILIES, PALETTES, SHAPES, familyOf, type LookChoice, type PaletteId } from "@/lib/themes/looks";

/** The palette each family shows in its preview tile. */
const PREVIEW: Record<(typeof LOOK_FAMILIES)[number]["id"], PaletteId> = {
  kid: "kid",
  teen: "teen-day",
  classic: "classic",
};

const PULSE_MODES: readonly { choice: LookChoice; label: string }[] = [
  { choice: "teen", label: "Match my phone" },
  { choice: "teen-day", label: "Day" },
  { choice: "teen-night", label: "Night" },
];

/**
 * A small drawing of a screen in one look. It is painted with that look's own
 * colours (not the look in use), so the three tiles can be compared side by side.
 */
function PreviewTile({ palette, night }: { palette: PaletteId; night?: boolean }) {
  const p = PALETTES[night ? "teen-night" : palette];
  const s = SHAPES[palette === "kid" ? "kid" : palette === "classic" ? "classic" : "teen"];
  return (
    <span
      aria-hidden="true"
      className="flex h-[84px] w-[108px] shrink-0 flex-col justify-between overflow-hidden p-2.5 sm:w-full"
      style={{ backgroundColor: p.background, borderRadius: 14, border: `1px solid ${p.border}` }}
    >
      <span
        className="flex items-center gap-1.5 px-2 py-1.5"
        style={{ backgroundColor: p.surface, borderRadius: 10, border: `1px solid ${p.border}` }}
      >
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: p.spark }} />
        <span className="h-1.5 w-10 rounded-full" style={{ backgroundColor: p.text }} />
      </span>
      <span
        className="flex h-6 items-center justify-center text-[11px] font-bold leading-none"
        style={{
          backgroundColor: p.primary,
          color: p.onPrimary,
          borderRadius: palette === "kid" ? 12 : palette === "classic" ? 9 : 7,
          fontFamily: s.fontDisplay,
        }}
      >
        Start
      </span>
    </span>
  );
}

/**
 * Lets a player pick how the app is drawn on this device. It changes colours,
 * type and shapes only. What an account may see or do still comes from its
 * age band on the server. Renders nothing until looks are released.
 */
export function LookPicker() {
  const { look, setLook } = useAgeBand();
  const groupId = useId();
  if (!look) return null;
  const family = familyOf(look);

  return (
    <section
      aria-labelledby={`${groupId}-title`}
      className="mb-6 rounded-2xl border border-themed-border bg-surface p-6 shadow-sm"
    >
      <h2
        id={`${groupId}-title`}
        className="flex items-center gap-2 font-[family-name:var(--font-display)] font-semibold text-themed-text"
      >
        <Palette className="h-5 w-5 text-brand" aria-hidden="true" />
        How the app looks
      </h2>
      <p className="mt-1 text-sm text-themed-muted">
        Pick the style you like. It changes colours and shapes on this device only.
      </p>

      <div role="radiogroup" aria-labelledby={`${groupId}-title`} className="mt-4 grid gap-2.5 sm:grid-cols-3">
        {LOOK_FAMILIES.map((option) => {
          const selected = option.id === family;
          return (
            <label
              key={option.id}
              className={`relative flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-2 transition-colors sm:flex-col sm:items-stretch sm:gap-2 duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand has-[:focus-visible]:ring-offset-2 ${
                selected ? "border-brand bg-brand-light/40" : "border-themed-border hover:border-themed-muted"
              }`}
            >
              <input
                type="radio"
                name={`${groupId}-look`}
                className="sr-only"
                checked={selected}
                onChange={() => setLook(option.choices[0])}
              />
              <PreviewTile palette={PREVIEW[option.id]} night={option.id === "teen" && look === "teen-night"} />
              <span className="min-w-0 flex-1 sm:px-0.5 sm:pb-0.5">
                <span className="block text-base font-bold text-themed-text">{option.name}</span>
                <span className="mt-0.5 block text-sm leading-snug text-themed-muted">{option.blurb}</span>
              </span>
              <span
                aria-hidden="true"
                className={`mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 sm:absolute sm:right-3 sm:top-3 sm:mr-0 ${
                  selected ? "border-brand bg-brand text-white" : "border-themed-border bg-surface text-transparent"
                }`}
              >
                <Check className="h-3.5 w-3.5" strokeWidth={3.5} />
              </span>
            </label>
          );
        })}
      </div>

      {family === "teen" && (
        <fieldset className="mt-4">
          <legend className="text-sm font-medium text-themed-text">Pulse brightness</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {PULSE_MODES.map((mode) => {
              const on = look === mode.choice;
              return (
                <label
                  key={mode.choice}
                  className={`flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand has-[:focus-visible]:ring-offset-2 ${
                    on ? "border-brand bg-brand text-white" : "border-themed-border bg-surface text-themed-text hover:bg-themed-bg"
                  }`}
                >
                  <input
                    type="radio"
                    name={`${groupId}-pulse`}
                    className="sr-only"
                    checked={on}
                    onChange={() => setLook(mode.choice)}
                  />
                  {mode.label}
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-themed-muted">Day is easier to read outside in bright sun.</p>
        </fieldset>
      )}
    </section>
  );
}
