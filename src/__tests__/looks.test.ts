import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  LOOK_CHOICES,
  LOOK_FAMILIES,
  NIGHT_HEAT,
  PALETTES,
  SOLID_FILLS,
  contrast,
  defaultLookFor,
  familyOf,
  findSolidFillClasses,
  isLookChoice,
  isLooksEnabled,
  lookSelector,
  looksCss,
  mix,
  nightHeatVars,
  nightRules,
  resolveLook,
  solidFillRules,
  type LookPalette,
  type PaletteId,
} from "@/lib/themes/looks";
import { THEME_TOKENS, tokensToCssVars } from "@/lib/themes/tokens";
import { GENERATED_CSS, buildLooksCss } from "../../scripts/build-looks-css.mjs";

const PALETTE_IDS = Object.keys(PALETTES) as PaletteId[];

/** The custom properties one look's block sets, read back out of the stylesheet. */
function varsFor(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `no block for ${selector}`).toBeGreaterThan(-1);
  const body = css.slice(start, css.indexOf("\n}\n", start));
  return Object.fromEntries([...body.matchAll(/^\s+(--[\w-]+): (.+);$/gm)].map((m) => [m[1], m[2]]));
}

describe("which look an account starts on", () => {
  it("gives each age band the look made for it", () => {
    expect(defaultLookFor("primary")).toBe("kid");
    expect(defaultLookFor("intermediate")).toBe("kid");
    expect(defaultLookFor("teen")).toBe("teen");
    expect(defaultLookFor("adult")).toBe("classic");
  });

  it("lets a stored choice win, whatever the band", () => {
    expect(resolveLook("classic", "primary")).toBe("classic");
    expect(resolveLook("kid", "adult")).toBe("kid");
    expect(resolveLook("teen-night", "intermediate")).toBe("teen-night");
  });

  it("falls back to the band's look when the cookie is missing or not a look", () => {
    for (const stored of [null, undefined, "", "Kid", "dark", "teen-dusk", "<script>", "classic "]) {
      expect(resolveLook(stored, "teen")).toBe("teen");
      expect(resolveLook(stored, "adult")).toBe("classic");
    }
  });

  it("accepts only the five named choices", () => {
    for (const choice of LOOK_CHOICES) expect(isLookChoice(choice)).toBe(true);
    for (const other of ["", "adult", "primary", 3, null, undefined, {}]) expect(isLookChoice(other)).toBe(false);
  });

  it("groups the choices into the three looks the picker shows", () => {
    expect(LOOK_FAMILIES.map((f) => f.id)).toEqual(["kid", "teen", "classic"]);
    expect(LOOK_FAMILIES.flatMap((f) => [...f.choices]).sort()).toEqual([...LOOK_CHOICES].sort());
    for (const family of LOOK_FAMILIES) {
      for (const choice of family.choices) expect(familyOf(choice)).toBe(family.id);
    }
  });
});

describe("the release flag", () => {
  it("is on only for the exact value 1", () => {
    expect(isLooksEnabled({ FINDAMINE_LOOKS_ENABLED: "1" })).toBe(true);
    for (const value of [undefined, "", "0", "true", "yes", "on", " 1"]) {
      expect(isLooksEnabled({ FINDAMINE_LOOKS_ENABLED: value })).toBe(false);
    }
  });
});

describe("palette contrast (WCAG AA, 4.5:1)", () => {
  // Each pair is a text colour on the ground it is actually drawn on.
  const pairs: [string, (p: LookPalette) => [string, string]][] = [
    ["text on the page", (p) => [p.text, p.background]],
    ["text on a card", (p) => [p.text, p.surface]],
    ["muted text on the page", (p) => [p.textSecondary, p.background]],
    ["muted text on a card", (p) => [p.textSecondary, p.surface]],
    ["main button label", (p) => [p.onPrimary, p.primary]],
    ["main button label on hover", (p) => [p.onPrimary, p.primaryDark]],
    ["brand text on a card", (p) => [p.primary, p.surface]],
    ["brand text on its tint", (p) => [p.primaryDark, p.primaryLight]],
    ["white on a feature card", (p) => ["#FFFFFF", p.ink]],
    ["white on a raised feature card", (p) => ["#FFFFFF", p.inkRaised]],
    ["muted text on a feature card", (p) => [p.onInkMuted, p.ink]],
    ["accent text on a feature card", (p) => [p.onInkAccent, p.ink]],
    ["done colour on a card", (p) => [p.juniper, p.surface]],
    ["done colour on its tint", (p) => [p.juniper, p.juniperTint]],
    ["white on the results screen", (p) => ["#FFFFFF", p.juniperDeep]],
    ["check mark on its bright circle", (p) => [p.juniperDeep, p.juniperBright]],
    ["link on the page", (p) => [p.link, p.background]],
    ["link on a card", (p) => [p.link, p.surface]],
    ["active tab label", (p) => [p.onSpark, p.spark]],
    ["success text on a card", (p) => [p.success, p.surface]],
    ["warning text on a card", (p) => [p.warning, p.surface]],
    ["error text on a card", (p) => [p.error, p.surface]],
    // Avatar initials: the secondary colour on a 10% tint of itself.
    ["initial on its own tint, on a card", (p) => [p.secondary, mix(p.surface, p.secondary, 0.1)]],
    ["initial on its own tint, on the page", (p) => [p.secondary, mix(p.background, p.secondary, 0.1)]],
  ];

  for (const id of PALETTE_IDS) {
    it(`${id}: every text pair is readable`, () => {
      const low = pairs
        .map(([name, pick]) => ({ name, ratio: contrast(...pick(PALETTES[id])) }))
        .filter((r) => r.ratio < 4.5)
        .map((r) => `${r.name} ${r.ratio.toFixed(2)}`);
      expect(low).toEqual([]);
    });
  }

  it("reads the contrast of known pairs correctly", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
    expect(contrast("#FFFFFF", "#FFFFFF")).toBe(1);
  });
});

describe("the stylesheet", () => {
  const css = looksCss(["bg-red-600", "hover:bg-red-700"]);

  it("has a block for every choice a player can make", () => {
    for (const choice of LOOK_CHOICES) expect(css).toContain(lookSelector(choice));
  });

  it("keeps every colour the adult design had before looks", () => {
    const classic = varsFor(css, lookSelector("classic"));
    const before = tokensToCssVars(THEME_TOKENS.adult);
    const dropped: string[] = [];
    for (const [name, value] of Object.entries(before)) {
      if (name in classic) expect(classic[name].toLowerCase(), name).toBe(String(value).toLowerCase());
      else dropped.push(name);
    }
    // The band tokens also carry sizes and spacing. No stylesheet or component
    // reads them, so a look does not repeat them. A colour must never be here.
    expect(dropped.filter((name) => name.startsWith("--color"))).toEqual([]);
    expect(dropped.sort()).toEqual(
      [
        "--animation-duration",
        "--band-spacing",
        "--border-radius",
        "--border-radius-lg",
        "--card-padding",
        "--font-size-base",
        "--font-size-heading",
        "--font-size-lg",
        "--font-size-sm",
        "--font-size-xl",
        "--font-weight",
        "--line-height",
        "--nav-icon-size",
        "--touch-target",
      ].sort()
    );
  });

  it("gives all four palettes the same set of variables", () => {
    const names = (selector: string) => Object.keys(varsFor(css, selector)).sort();
    const classic = names(lookSelector("classic"));
    expect(names(lookSelector("kid"))).toEqual(classic);
    // Night adds the remapped stock colours on top of the shared set.
    expect(names(lookSelector("teen-night"))).toEqual(expect.arrayContaining(classic));
  });

  it("turns Pulse dark with the phone only for the choice that follows the phone", () => {
    const media = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    expect(media).toContain(lookSelector("teen"));
    expect(media).not.toContain(lookSelector("teen-day"));
    expect(media).not.toContain(lookSelector("kid"));
    expect(media).not.toContain(lookSelector("classic"));
  });

  it("matches the checked-in file (run `npm run looks:build` if this fails)", () => {
    expect(readFileSync(GENERATED_CSS, "utf8")).toBe(buildLooksCss().css);
  });
});

describe("solid fills at night", () => {
  it("finds the stock fills that carry white text", () => {
    const source = `<a className="bg-red-600 hover:bg-red-700 text-white bg-red-600/20 bg-red-500 border-red-700 group-hover:bg-green-700 bg-sky-600">`;
    // Sky fills are not in the table: a look redraws them in its brand colour (looks.css).
    expect(findSolidFillClasses(source)).toEqual(["bg-red-600", "hover:bg-red-700", "group-hover:bg-green-700"]);
  });

  it("pins each one back to its stock colour", () => {
    const rules = solidFillRules(["bg-red-600", "hover:bg-red-700", "bg-red-600"], "S");
    expect(rules).toContain(`S :is(.bg-red-600) { background-color: ${SOLID_FILLS["red-600"]}; }`);
    expect(rules).toContain(`S :is(.hover\\:bg-red-700:hover) { background-color: ${SOLID_FILLS["red-700"]}; }`);
  });

  it("refuses a fill or variant it has no answer for", () => {
    expect(() => solidFillRules(["bg-teal-700"], "S")).toThrow(/no stock colour/);
    expect(() => solidFillRules(["peer-checked:bg-red-600"], "S")).toThrow(/unknown variant/);
  });

  it("holds only colours that pass AA under a white label", () => {
    for (const [name, hex] of Object.entries(SOLID_FILLS)) {
      expect(contrast("#FFFFFF", hex), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("hot and cold colours at night", () => {
  const css = looksCss();

  it("keeps the hunt label and arrow readable on the dark card", () => {
    const { surface } = PALETTES["teen-night"];
    for (const text of [NIGHT_HEAT.coldText, NIGHT_HEAT.hotText, NIGHT_HEAT.burningText]) {
      expect(contrast(text, surface)).toBeGreaterThanOrEqual(7);
    }
    expect(contrast(NIGHT_HEAT.coldText, NIGHT_HEAT.coldTint)).toBeGreaterThanOrEqual(7);
    expect(contrast(NIGHT_HEAT.hotText, NIGHT_HEAT.hotTint)).toBeGreaterThanOrEqual(7);
    expect(contrast(NIGHT_HEAT.burningText, NIGHT_HEAT.hotTint)).toBeGreaterThanOrEqual(7);
  });

  it("sets them only on the night palette", () => {
    const names = nightHeatVars().map(([name]) => name);
    expect(Object.keys(varsFor(css, lookSelector("teen-night")))).toEqual(expect.arrayContaining(names));
    for (const look of ["classic", "kid", "teen-day"] as const) {
      const set = Object.keys(varsFor(css, lookSelector(look)));
      for (const name of names) expect(set).not.toContain(name);
    }
  });
});

describe("night rules for colours that do two jobs", () => {
  const rules = nightRules("S");

  it("sends ink and deep-green text to a light colour", () => {
    expect(rules).toContain("S .text-ink { color: var(--color-text); }");
    expect(rules).toMatch(/S \.text-juniper-deep:not\(\.bg-white\)[^{]*\{ color: var\(--color-juniper\); \}/);
  });

  it("keeps deep-green text dark on the fills that stay light", () => {
    const selector = rules.split("\n").find((line) => line.includes(".text-juniper-deep"))!;
    for (const light of [".bg-white", ".bg-juniper-bright", ".fm-btn-light"]) expect(selector).toContain(`:not(${light})`);
  });

  it("puts dark text on the bright status fills, in both spellings", () => {
    expect(rules).toContain(".bg-success");
    expect(rules).toContain(".bg-\\[var\\(--color-success\\)\\]");
    expect(rules).toMatch(/\.bg-accent[^{]*\) \.text-white \{ color: var\(--color-background\); \}/);
    // The night status colours really are too bright for white text.
    const night = PALETTES["teen-night"];
    for (const fill of [night.success, night.warning, night.error, night.juniper, night.link]) {
      expect(contrast("#FFFFFF", fill)).toBeLessThan(4.5);
      expect(contrast(night.background, fill)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
