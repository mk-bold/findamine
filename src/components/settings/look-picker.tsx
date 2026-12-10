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
      className="relative flex h-[88px] w-[112px] shrink-0 flex-col justify-between overflow-hidden p-2 sm:w-full"
      style={{
        backgroundColor: p.background,
        borderRadius: 14,
        border: palette === "kid" ? `2px solid ${p.text}` : `1px solid ${p.border}`,
        boxShadow: palette === "kid" ? `0 3px 0 ${p.text}` : undefined,
      }}
    >
      {palette === "kid" ? (
        <svg viewBox="0 0 120 38" className="h-9 w-full">
          <circle cx="18" cy="14" r="8" fill={p.spark} stroke={p.text} strokeWidth="2" />
          <path d="M8 34 Q 44 12, 82 28 T 114 20" fill="none" stroke={p.juniper} strokeWidth="3" strokeDasharray="4 4" strokeLinecap="round" />
          <circle cx="96" cy="16" r="7" fill={p.primary} stroke={p.text} strokeWidth="2" />
        </svg>
      ) : palette === "classic" ? (
        <svg viewBox="0 0 120 38" className="h-9 w-full">
          <path d="M4 30 C 30 14, 52 34, 86 12 C 102 4, 112 10, 118 8" fill="none" stroke={p.border} strokeWidth="1.5" />
          <path d="M4 20 C 34 6, 62 24, 96 6" fill="none" stroke={p.border} strokeWidth="1.5" />
          <circle cx="92" cy="18" r="11" fill={p.primaryLight} stroke={p.primary} strokeWidth="1.5" />
          <polygon points="92,11 95,21 92,19 89,21" fill={p.secondary} />
        </svg>
      ) : (
        <svg viewBox="0 0 120 38" className="h-9 w-full">
          <line x1="0" y1="19" x2="120" y2="19" stroke={p.border} strokeWidth="1" />
          <line x1="60" y1="0" x2="60" y2="38" stroke={p.border} strokeWidth="1" />
          <circle cx="60" cy="19" r="14" fill="none" stroke={p.spark} strokeWidth="1.5" strokeOpacity="0.6" />
          <circle cx="60" cy="19" r="6" fill={p.spark} />
        </svg>
      )}
      <span
        className="flex h-6 items-center justify-center text-[11px] font-bold leading-none"
        style={{
          backgroundColor: p.primary,
          color: p.onPrimary,
          borderRadius: s.radiusLg,
          fontFamily: s.fontDisplay,
        }}
      >
        {palette === "kid" ? "Let's Go!" : palette === "classic" ? "Field Log" : "LOCK IN"}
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
