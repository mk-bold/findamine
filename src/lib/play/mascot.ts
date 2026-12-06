/**
 * Celebration mascot: a small, customizable character that cheers when a player
 * finds a stop, as a photo-free alternative to celebrating with a child's
 * picture.
 *
 * Privacy by construction: the choice is a species + colour from fixed lists,
 * stored only in this browser (localStorage). There is no free-text name, no
 * photo, no likeness data, and nothing is sent to the server. Display only —
 * it never changes scoring, timing or any logged research event.
 */

import type { CelebrationTone } from "@/lib/play/celebration";

export const MASCOT_STORAGE_KEY = "findamine.mascot.v1";

export const MASCOT_SPECIES = [
  { id: "fox", label: "Fox", emoji: "🦊" },
  { id: "owl", label: "Owl", emoji: "🦉" },
  { id: "turtle", label: "Turtle", emoji: "🐢" },
  { id: "otter", label: "Otter", emoji: "🦦" },
  { id: "bee", label: "Bee", emoji: "🐝" },
  { id: "dragon", label: "Dragon", emoji: "🐉" },
] as const;

/** Background colours; each pairs with dark text/emoji for contrast. */
export const MASCOT_COLORS = [
  { id: "sky", label: "Sky", hex: "#BAE6FD" },
  { id: "mint", label: "Mint", hex: "#BBF7D0" },
  { id: "sun", label: "Sunshine", hex: "#FEF08A" },
  { id: "peach", label: "Peach", hex: "#FED7AA" },
  { id: "lilac", label: "Lilac", hex: "#E9D5FF" },
  { id: "rose", label: "Rose", hex: "#FECDD3" },
] as const;

export type MascotSpeciesId = (typeof MASCOT_SPECIES)[number]["id"];
export type MascotColorId = (typeof MASCOT_COLORS)[number]["id"];

export interface MascotChoice {
  species: MascotSpeciesId;
  color: MascotColorId;
  /** When false the player has turned the mascot off. */
  enabled: boolean;
}

export const DEFAULT_MASCOT: MascotChoice = { species: "fox", color: "sky", enabled: true };

const SPECIES_IDS = new Set<string>(MASCOT_SPECIES.map((s) => s.id));
const COLOR_IDS = new Set<string>(MASCOT_COLORS.map((c) => c.id));

/** Parse a stored value defensively; anything unexpected falls back to the default. */
export function parseMascot(raw: string | null | undefined): MascotChoice {
  if (!raw) return DEFAULT_MASCOT;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const species = typeof v.species === "string" && SPECIES_IDS.has(v.species) ? v.species : DEFAULT_MASCOT.species;
    const color = typeof v.color === "string" && COLOR_IDS.has(v.color) ? v.color : DEFAULT_MASCOT.color;
    const enabled = typeof v.enabled === "boolean" ? v.enabled : DEFAULT_MASCOT.enabled;
    return { species: species as MascotSpeciesId, color: color as MascotColorId, enabled };
  } catch {
    return DEFAULT_MASCOT;
  }
}

export function serializeMascot(choice: MascotChoice): string {
  return JSON.stringify({ species: choice.species, color: choice.color, enabled: choice.enabled });
}

export function mascotSpecies(id: MascotSpeciesId) {
  return MASCOT_SPECIES.find((s) => s.id === id) ?? MASCOT_SPECIES[0];
}

export function mascotColor(id: MascotColorId) {
  return MASCOT_COLORS.find((c) => c.id === id) ?? MASCOT_COLORS[0];
}

const CHEERS: Record<CelebrationTone, readonly string[]> = {
  perfect: ["{name} is doing a victory dance!", "{name} can't believe how fast you were!"],
  success: ["{name} gives you a high five!", "{name} is cheering for you!"],
  partial: ["{name} says: so close!", "{name} thinks you're on the right track."],
  effort: ["{name} says: keep exploring!", "{name} is proud you kept trying."],
};

/** Deterministic cheer line for a tone, so re-renders never re-roll the message. */
export function mascotCheer(choice: MascotChoice, tone: CelebrationTone, seed = 0): string {
  const pool = CHEERS[tone];
  const line = pool[Math.abs(Math.trunc(seed)) % pool.length];
  return line.replace("{name}", `Your ${mascotSpecies(choice.species).label.toLowerCase()}`);
}
