"use client";

import { m } from "framer-motion";
import { useReducedMotion } from "@/lib/hooks/use-reduced-motion";
import { MASCOT_COLORS, MASCOT_SPECIES, mascotColor, mascotSpecies, type MascotChoice } from "@/lib/play/mascot";
import { useMascot } from "@/lib/play/use-mascot";

/** The mascot itself: an emoji on a coloured disc. Decorative unless labelled. */
export function MascotBadge({
  choice,
  size = "lg",
  animate = false,
  label,
}: {
  choice: MascotChoice;
  size?: "sm" | "lg";
  animate?: boolean;
  label?: string;
}) {
  const reducedMotion = useReducedMotion();
  const species = mascotSpecies(choice.species);
  const color = mascotColor(choice.color);
  const dims = size === "lg" ? "h-20 w-20 text-5xl" : "h-10 w-10 text-2xl";
  const bounce = animate && !reducedMotion;
  return (
    <m.div
      className={`mx-auto flex items-center justify-center rounded-full ${dims}`}
      style={{ backgroundColor: color.hex }}
      animate={bounce ? { y: [0, -10, 0, -6, 0], rotate: [0, -6, 6, -3, 0] } : undefined}
      transition={bounce ? { duration: 1.2, ease: "easeOut" } : undefined}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span>{species.emoji}</span>
    </m.div>
  );
}

/** Settings card for choosing (or turning off) the celebration mascot. */
export function MascotPicker() {
  const [choice, setChoice] = useMascot();
  const species = mascotSpecies(choice.species);

  return (
    <section aria-labelledby="mascot-heading" className="rounded-2xl bg-white border border-gray-100 shadow-sm p-6 mb-6">
      <h2 id="mascot-heading" className="text-base font-semibold text-gray-900">
        Celebration buddy
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        Pick a buddy to cheer when you find a stop. Your choice stays on this device and isn&apos;t shared.
      </p>

      <div className="mt-4 flex items-center gap-4">
        <MascotBadge choice={choice} label={`Your ${species.label.toLowerCase()} buddy`} />
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={choice.enabled}
            onChange={(e) => setChoice({ ...choice, enabled: e.target.checked })}
          />
          Show my buddy in celebrations
        </label>
      </div>

      <fieldset className="mt-5" disabled={!choice.enabled}>
        <legend className="text-sm font-medium text-gray-700">Buddy</legend>
        <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {MASCOT_SPECIES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={choice.species === s.id}
              onClick={() => setChoice({ ...choice, species: s.id })}
              className={`min-h-11 rounded-xl border px-2 py-2 text-sm transition-colors disabled:opacity-50 ${
                choice.species === s.id ? "border-brand bg-brand/10 font-semibold" : "border-gray-200 hover:bg-gray-50"
              }`}
            >
              <span aria-hidden="true" className="mr-1">{s.emoji}</span>
              {s.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-4" disabled={!choice.enabled}>
        <legend className="text-sm font-medium text-gray-700">Colour</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {MASCOT_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={choice.color === c.id}
              aria-label={c.label}
              title={c.label}
              onClick={() => setChoice({ ...choice, color: c.id })}
              className={`h-11 w-11 rounded-full border-2 disabled:opacity-50 ${
                choice.color === c.id ? "border-gray-900" : "border-transparent"
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
      </fieldset>
    </section>
  );
}
