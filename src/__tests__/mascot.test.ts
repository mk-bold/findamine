import { describe, expect, it } from "vitest";
import {
  DEFAULT_MASCOT,
  MASCOT_COLORS,
  MASCOT_SPECIES,
  mascotCheer,
  parseMascot,
  serializeMascot,
} from "@/lib/play/mascot";

describe("parseMascot", () => {
  it("falls back to the default for missing or malformed values", () => {
    expect(parseMascot(null)).toEqual(DEFAULT_MASCOT);
    expect(parseMascot("not json")).toEqual(DEFAULT_MASCOT);
    expect(parseMascot("[]")).toEqual(DEFAULT_MASCOT);
  });

  it("rejects unknown species and colours individually", () => {
    expect(parseMascot(JSON.stringify({ species: "unicorn", color: "mint", enabled: false }))).toEqual({
      species: DEFAULT_MASCOT.species,
      color: "mint",
      enabled: false,
    });
  });

  it("round-trips a valid choice", () => {
    const choice = { species: "owl", color: "lilac", enabled: true } as const;
    expect(parseMascot(serializeMascot(choice))).toEqual(choice);
  });

  it("never stores anything beyond species, colour and the on/off flag", () => {
    const stored = JSON.parse(serializeMascot({ ...DEFAULT_MASCOT, ...({ name: "Sam" } as object) }));
    expect(Object.keys(stored).sort()).toEqual(["color", "enabled", "species"]);
  });
});

describe("mascot lists", () => {
  it("has unique ids", () => {
    expect(new Set(MASCOT_SPECIES.map((s) => s.id)).size).toBe(MASCOT_SPECIES.length);
    expect(new Set(MASCOT_COLORS.map((c) => c.id)).size).toBe(MASCOT_COLORS.length);
  });
});

describe("mascotCheer", () => {
  it("is deterministic and names the chosen species", () => {
    const a = mascotCheer({ ...DEFAULT_MASCOT, species: "turtle" }, "success", 3);
    expect(a).toBe(mascotCheer({ ...DEFAULT_MASCOT, species: "turtle" }, "success", 3));
    expect(a).toMatch(/turtle/);
    expect(a).not.toMatch(/\{name\}/);
  });
});
