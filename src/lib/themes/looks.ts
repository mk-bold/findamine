/**
 * Looks: how the app is drawn, kept apart from the age band.
 *
 * The age band (lib/themes/tokens.ts, lib/utils/age-band.ts) is decided on the
 * server from the account and drives safety and scaffolding: hints, AI help,
 * what a child may do. A look is only paint: colours, type, corner radius and
 * shadows. A player starts on the look made for their age and may switch to
 * another one. Switching a look never changes a permission.
 *
 * Three looks, four palettes:
 *   kid      Explorer     ages 12 and under   bright, round, toy-like
 *   teen     Pulse        ages 13 to 17       day and night palettes
 *   classic  Field Guide  adults              the trail-paper design
 *
 * This file is the single source for every look colour. `looksCss()` turns it
 * into `src/app/looks.generated.css` (run `npm run looks:build`); a test fails
 * if the checked-in file is stale, and another checks every palette for
 * readable contrast.
 */
import type { AgeBand } from "./tokens";

export type PaletteId = "kid" | "teen-day" | "teen-night" | "classic";

/** What a player can pick. "teen" follows the phone's light or dark setting. */
export type LookChoice = "kid" | "teen" | "teen-day" | "teen-night" | "classic";

export const LOOK_CHOICES: readonly LookChoice[] = ["kid", "teen", "teen-day", "teen-night", "classic"];

/** Cookie that remembers the chosen look on this device. Not tied to the account. */
export const LOOK_COOKIE = "fm_look";

/** Release flag. Off: the app keeps the pre-looks band colours exactly. */
export function isLooksEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.FINDAMINE_LOOKS_ENABLED === "1";
}

export function isLookChoice(value: unknown): value is LookChoice {
  return typeof value === "string" && (LOOK_CHOICES as readonly string[]).includes(value);
}

/** The look a band starts on before the player picks one. */
export function defaultLookFor(band: AgeBand): LookChoice {
  if (band === "primary" || band === "intermediate") return "kid";
  if (band === "teen") return "teen";
  return "classic";
}

/** A stored choice wins when it names a real look; otherwise the band's default. */
export function resolveLook(stored: string | null | undefined, band: AgeBand): LookChoice {
  return isLookChoice(stored) ? stored : defaultLookFor(band);
}

/** The three looks as a player sees them, for the picker. */
export const LOOK_FAMILIES = [
  { id: "kid", name: "Explorer", blurb: "Bright and bold, with big buttons.", choices: ["kid"] },
  { id: "teen", name: "Pulse", blurb: "Sharp and fast. Day or night.", choices: ["teen", "teen-day", "teen-night"] },
  { id: "classic", name: "Field Guide", blurb: "Calm trail paper. Easy on the eyes.", choices: ["classic"] },
] as const satisfies readonly { id: string; name: string; blurb: string; choices: readonly LookChoice[] }[];

export type LookFamilyId = (typeof LOOK_FAMILIES)[number]["id"];

export function familyOf(choice: LookChoice): LookFamilyId {
  return choice === "kid" ? "kid" : choice === "classic" ? "classic" : "teen";
}

export interface LookPalette {
  scheme: "light" | "dark";
  primary: string;
  primaryLight: string;
  primaryDark: string;
  /** Text and icons on a `primary` fill. */
  onPrimary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
  textSecondary: string;
  border: string;
  success: string;
  warning: string;
  error: string;
  /** Dark feature surfaces: resume card, mini-bar, clue card. White text sits on them. */
  ink: string;
  inkRaised: string;
  onInkMuted: string;
  onInkAccent: string;
  divider: string;
  grabber: string;
  /** Progress and "done" colour, with its tint, deep ground and on-dark version. */
  juniper: string;
  juniperTint: string;
  juniperDeep: string;
  juniperBright: string;
  skyTint: string;
  mapGround: string;
  link: string;
  linkDark: string;
  /** Decorative highlight (stars, the active tab). Never used for text on a light ground. */
  spark: string;
  onSpark: string;
  /** A soft wash of colour behind the top of every screen. */
  glow: string;
}

export interface LookShape {
  fontDisplay: string;
  fontBody: string;
  radiusLg: string;
  radiusXl: string;
  radius2xl: string;
  radiusCard: string;
  radiusSheet: string;
  shadowCard: string;
  shadowFloat: string;
  shadowRaised: string;
  shadowCta: string;
}

const FREDOKA = "'Fredoka', 'Nunito', system-ui, sans-serif";
const SERIF = "'Fraunces', 'Georgia', 'Times New Roman', serif";
const INTER = "'Inter', system-ui, sans-serif";

export const PALETTES: Record<PaletteId, LookPalette> = {
  /* Field Guide: the trail-marker design, unchanged. */
  classic: {
    scheme: "light",
    primary: "#C2410C",
    primaryLight: "#FDE7DA",
    primaryDark: "#9A3412",
    onPrimary: "#FFFFFF",
    secondary: "#2F6B55",
    accent: "#1A6FA6",
    background: "#FAF7F0",
    surface: "#FFFFFF",
    text: "#1C2430",
    textSecondary: "#5B6472",
    border: "#E6E0D4",
    success: "#2F6B55",
    warning: "#B45309",
    error: "#B42318",
    ink: "#1C2430",
    inkRaised: "#26303E",
    onInkMuted: "#C9CFD8",
    onInkAccent: "#F59E6B",
    divider: "#EFEAE0",
    grabber: "#D3CCBE",
    juniper: "#2F6B55",
    juniperTint: "#DCEBE4",
    juniperDeep: "#1F4D3D",
    juniperBright: "#6FCF97",
    skyTint: "#DCE9F3",
    mapGround: "#EDF0E6",
    link: "#1A6FA6",
    linkDark: "#145782",
    spark: "#FDE7DA",
    onSpark: "#9A3412",
    glow: "transparent",
  },

  /* Explorer: sunny paper, blueberry actions, sunshine highlights. */
  kid: {
    scheme: "light",
    primary: "#2554D9",
    primaryLight: "#DDE7FF",
    primaryDark: "#1A3BA3",
    onPrimary: "#FFFFFF",
    secondary: "#157547",
    accent: "#A14E00",
    background: "#FFF6DF",
    surface: "#FFFFFF",
    text: "#1F1B4B",
    textSecondary: "#575283",
    border: "#EAD9AE",
    success: "#167A4A",
    warning: "#A14E00",
    error: "#C0291B",
    ink: "#2B2577",
    inkRaised: "#3A3396",
    onInkMuted: "#D3CFF7",
    onInkAccent: "#FFD45E",
    divider: "#F4E9CC",
    grabber: "#DBCA9D",
    juniper: "#167A4A",
    juniperTint: "#D4F3E0",
    juniperDeep: "#0D5733",
    juniperBright: "#7DE5A9",
    skyTint: "#DCEBFF",
    mapGround: "#EAF3DF",
    link: "#1E4BC9",
    linkDark: "#163A9C",
    spark: "#FFD45E",
    onSpark: "#1F1B4B",
    glow: "#CFE6FF",
  },

  /* Pulse by day: cool paper, violet actions, lime highlights. */
  "teen-day": {
    scheme: "light",
    primary: "#5335D9",
    primaryLight: "#E7E2FF",
    primaryDark: "#3B22A8",
    onPrimary: "#FFFFFF",
    secondary: "#0A734F",
    accent: "#0B62B8",
    background: "#F3F4FB",
    surface: "#FFFFFF",
    text: "#10131F",
    textSecondary: "#555C78",
    border: "#DADDEC",
    success: "#0B7A54",
    warning: "#9A5200",
    error: "#C2261B",
    ink: "#10131F",
    inkRaised: "#1C2138",
    onInkMuted: "#C3C8DB",
    onInkAccent: "#C8F23A",
    divider: "#E9EBF5",
    grabber: "#C5C9DE",
    juniper: "#0B7A54",
    juniperTint: "#D3F5E6",
    juniperDeep: "#075239",
    juniperBright: "#5BE3A6",
    skyTint: "#DDEBFB",
    mapGround: "#E8ECF3",
    link: "#0B62B8",
    linkDark: "#084A8C",
    spark: "#C8F23A",
    onSpark: "#10131F",
    glow: "rgb(83 53 217 / 0.16)",
  },

  /* Pulse by night: night sky, lime actions, violet feature cards. */
  "teen-night": {
    scheme: "dark",
    primary: "#C8F23A",
    primaryLight: "#27311B",
    primaryDark: "#DAF870",
    onPrimary: "#10131F",
    secondary: "#A99CFF",
    accent: "#6CCBFF",
    background: "#0C0F1D",
    surface: "#161A2E",
    text: "#F3F4FA",
    textSecondary: "#A9B0C8",
    border: "#2C3254",
    success: "#4ADE94",
    warning: "#FBBF4A",
    error: "#FF8A80",
    ink: "#2B1F86",
    inkRaised: "#3A2CA6",
    onInkMuted: "#D2CCFF",
    onInkAccent: "#C8F23A",
    divider: "#232845",
    grabber: "#3B426A",
    juniper: "#3DDC97",
    juniperTint: "#143327",
    juniperDeep: "#0D3D2B",
    juniperBright: "#6FE8AE",
    skyTint: "#15243C",
    mapGround: "#121829",
    link: "#7CC4FF",
    linkDark: "#A9D8FF",
    spark: "#C8F23A",
    onSpark: "#10131F",
    glow: "rgb(83 53 217 / 0.34)",
  },
};

export const SHAPES: Record<LookFamilyId, LookShape> = {
  classic: {
    fontDisplay: SERIF,
    fontBody: INTER,
    radiusLg: "0.5rem",
    radiusXl: "0.75rem",
    radius2xl: "1rem",
    radiusCard: "20px",
    radiusSheet: "28px",
    shadowCard: "0 1px 2px rgb(28 36 48 / 0.06), 0 2px 6px rgb(28 36 48 / 0.04)",
    shadowFloat: "0 8px 28px rgb(28 36 48 / 0.14)",
    shadowRaised: "0 4px 14px rgb(28 36 48 / 0.16)",
    shadowCta: "0 8px 20px rgb(39 94 73 / 0.32)",
  },
  kid: {
    fontDisplay: FREDOKA,
    fontBody: "'Nunito', 'Inter', system-ui, sans-serif",
    radiusLg: "0.875rem",
    radiusXl: "1.125rem",
    radius2xl: "1.375rem",
    radiusCard: "28px",
    radiusSheet: "32px",
    shadowCard: "0 2px 8px rgb(31 27 75 / 0.06)",
    shadowFloat: "0 10px 26px rgb(31 27 75 / 0.12)",
    shadowRaised: "0 4px 14px rgb(31 27 75 / 0.10)",
    shadowCta: "0 6px 18px rgb(37 84 217 / 0.28)",
  },
  teen: {
    fontDisplay: "'Space Grotesk', 'DM Sans', system-ui, sans-serif",
    fontBody: "'DM Sans', 'Inter', system-ui, sans-serif",
    radiusLg: "0.375rem",
    radiusXl: "0.625rem",
    radius2xl: "0.875rem",
    radiusCard: "16px",
    radiusSheet: "22px",
    shadowCard: "0 1px 0 rgb(16 19 31 / 0.05)",
    shadowFloat: "0 12px 32px rgb(5 7 15 / 0.28)",
    shadowRaised: "0 6px 18px rgb(5 7 15 / 0.24)",
    shadowCta: "0 8px 22px rgb(83 53 217 / 0.35)",
  },
};

/* ─── Colour maths (sRGB, WCAG 2.x) ─────────────────────────────────────── */

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a 6-digit hex colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: readonly number[]): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/** `amount` of `over` laid on `base` (0 = base, 1 = over). */
export function mix(base: string, over: string, amount: number): string {
  const a = hexToRgb(base);
  const b = hexToRgb(over);
  return toHex(a.map((v, i) => v + (b[i] - v) * amount));
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/* ─── Night remap of Tailwind's stock palette ───────────────────────────────
   Older screens still use stock classes (text-gray-700, bg-amber-50, ...).
   On the night palette those are remapped as a whole so text stays light on
   dark, tinted boxes turn into dark tints, and nothing ends up light-on-light.
   Solid fills that carry white text (bg-red-600, bg-gray-800 and the like)
   keep their stock colour through explicit class rules: see `solidFillRules`.
   Sky fills are the exception: every look redraws them in its brand colour
   (looks.css), so they are not in the table. */

const NIGHT_GRAY: Record<number, string> = {
  50: "#12162A",
  100: "#1A1F38",
  200: "#262C4A",
  300: "#343B60",
  400: "#8088A8",
  500: "#9BA3BF",
  600: "#B4BAD1",
  700: "#CDD2E3",
  800: "#E3E6F1",
  900: "#F3F4FA",
};

/** Stock Tailwind colours the remap needs: 200 and 300 for text, 500 as the tint base. */
const STOCK: Record<string, { 200: string; 300: string; 500: string }> = {
  red: { 200: "#FECACA", 300: "#FCA5A5", 500: "#EF4444" },
  orange: { 200: "#FED7AA", 300: "#FDBA74", 500: "#F97316" },
  amber: { 200: "#FDE68A", 300: "#FCD34D", 500: "#F59E0B" },
  yellow: { 200: "#FEF08A", 300: "#FDE047", 500: "#EAB308" },
  green: { 200: "#BBF7D0", 300: "#86EFAC", 500: "#22C55E" },
  emerald: { 200: "#A7F3D0", 300: "#6EE7B7", 500: "#10B981" },
  teal: { 200: "#99F6E4", 300: "#5EEAD4", 500: "#14B8A6" },
  sky: { 200: "#BAE6FD", 300: "#7DD3FC", 500: "#0EA5E9" },
  blue: { 200: "#BFDBFE", 300: "#93C5FD", 500: "#3B82F6" },
  violet: { 200: "#DDD6FE", 300: "#C4B5FD", 500: "#8B5CF6" },
  purple: { 200: "#E9D5FF", 300: "#D8B4FE", 500: "#A855F7" },
};

/**
 * Colour of the solid fills that keep white text on the night palette. Each
 * is at least 4.5:1 under white. Green is drawn one shade darker than stock
 * in every look (looks.css holds the same two values for the day palettes).
 */
export const SOLID_FILLS: Record<string, string> = {
  "gray-700": "#374151",
  "gray-800": "#1F2937",
  "gray-900": "#0A0D18",
  "red-600": "#DC2626",
  "red-700": "#B91C1C",
  "red-800": "#991B1B",
  // One shade darker than stock: stock green-600 is 3.3:1 under a white label.
  "green-600": "#15803D",
  "green-700": "#166534",
  "violet-600": "#7C3AED",
  "violet-700": "#6D28D9",
};

/**
 * The hunt screen's hot and cold label and its arrow badge are dark colours
 * made for a white card (lib/play/proximity.ts). On the night palette that
 * card is dark, so they swap to these. Each text colour is at least 7:1 on
 * the night surface and on its tint, the bar the day colours meet on white.
 */
export const NIGHT_HEAT = {
  coldText: "#8CCBFF",
  hotText: "#FFB38A",
  burningText: "#FF9D7A",
  coldTint: "#15243C",
  hotTint: "#3B2219",
} as const;

/** The variables the hunt panel reads. Unset in every other palette, so its own colours apply. */
export function nightHeatVars(): [string, string][] {
  return [
    ["--heat-cold-text", NIGHT_HEAT.coldText],
    ["--heat-hot-text", NIGHT_HEAT.hotText],
    ["--heat-burning-text", NIGHT_HEAT.burningText],
    ["--heat-cold-tint", NIGHT_HEAT.coldTint],
    ["--heat-hot-tint", NIGHT_HEAT.hotTint],
  ];
}

function nightStockVars(p: LookPalette): [string, string][] {
  const out: [string, string][] = Object.entries(NIGHT_GRAY).map(([shade, hex]) => [`--color-gray-${shade}`, hex]);
  for (const [family, stock] of Object.entries(STOCK)) {
    out.push(
      [`--color-${family}-50`, mix(p.surface, stock[500], 0.13)],
      [`--color-${family}-100`, mix(p.surface, stock[500], 0.2)],
      [`--color-${family}-200`, mix(p.surface, stock[500], 0.34)],
      [`--color-${family}-600`, stock[300]],
      [`--color-${family}-700`, stock[300]],
      [`--color-${family}-800`, stock[200]],
      [`--color-${family}-900`, stock[200]]
    );
  }
  return out;
}

/* ─── CSS ───────────────────────────────────────────────────────────────── */

function paletteVars(p: LookPalette, s: LookShape): [string, string][] {
  return [
    ["color-scheme", p.scheme],
    ["--color-primary", p.primary],
    ["--color-primary-light", p.primaryLight],
    ["--color-primary-dark", p.primaryDark],
    ["--look-on-primary", p.onPrimary],
    ["--color-secondary", p.secondary],
    ["--color-accent", p.accent],
    ["--color-background", p.background],
    ["--color-surface", p.surface],
    ["--color-text", p.text],
    ["--color-text-secondary", p.textSecondary],
    ["--color-border", p.border],
    ["--color-success", p.success],
    ["--color-warning", p.warning],
    ["--color-error", p.error],
    ["--color-ink", p.ink],
    ["--color-ink-raised", p.inkRaised],
    ["--color-on-ink-muted", p.onInkMuted],
    ["--color-on-ink-accent", p.onInkAccent],
    ["--color-divider", p.divider],
    ["--color-grabber", p.grabber],
    ["--color-juniper", p.juniper],
    ["--color-juniper-tint", p.juniperTint],
    ["--color-juniper-deep", p.juniperDeep],
    ["--color-juniper-bright", p.juniperBright],
    ["--color-sky-tint", p.skyTint],
    ["--color-map-ground", p.mapGround],
    ["--color-link", p.link],
    ["--color-link-dark", p.linkDark],
    ["--look-spark", p.spark],
    ["--look-on-spark", p.onSpark],
    ["--look-glow", p.glow],
    ["--font-display", s.fontDisplay],
    ["--font-family", s.fontBody],
    ["--radius-lg", s.radiusLg],
    ["--radius-xl", s.radiusXl],
    ["--radius-2xl", s.radius2xl],
    ["--radius-card", s.radiusCard],
    ["--radius-sheet", s.radiusSheet],
    ["--shadow-card", s.shadowCard],
    ["--shadow-float", s.shadowFloat],
    ["--shadow-raised", s.shadowRaised],
    ["--shadow-cta", s.shadowCta],
  ];
}

/**
 * Selector for "the page is drawn in this look". The provider puts
 * `data-look-root` on its wrapper, which is in the server HTML, so `:has()`
 * themes the whole document on the first paint. Browsers without `:has()` drop
 * that branch and match `html[data-look]`, which the provider sets once React
 * is running.
 */
export function lookSelector(choice: LookChoice): string {
  return `:is(html[data-look="${choice}"], html:has([data-look-root="${choice}"]))`;
}

function block(selector: string, vars: [string, string][], indent = ""): string {
  return `${indent}${selector} {\n${vars.map(([k, v]) => `${indent}  ${k}: ${v};`).join("\n")}\n${indent}}\n`;
}

/** Tailwind variants a solid fill may carry, and the selector each one needs. */
const VARIANT_SELECTORS: Record<string, (cls: string) => string> = {
  "": (cls) => `.${cls}`,
  hover: (cls) => `.${cls}:hover`,
  focus: (cls) => `.${cls}:focus`,
  active: (cls) => `.${cls}:active`,
  "group-hover": (cls) => `.group:hover .${cls}`,
};

/**
 * Rules that pin solid fills to their stock colour on the night palette.
 * `classes` are the fill classes found in the source, such as "bg-sky-600" or
 * "hover:bg-red-700". Throws on a variant it does not know, so a new one is
 * noticed instead of silently turning a white-text button pale.
 */
export function solidFillRules(classes: readonly string[], scope: string, indent = ""): string {
  const byColor = new Map<string, string[]>();
  for (const cls of [...new Set(classes)].sort()) {
    const m = /^(?:([a-z-]+):)?bg-([a-z]+-\d{3})$/.exec(cls);
    if (!m || !(m[2] in SOLID_FILLS)) throw new Error(`looks: no stock colour for solid fill class "${cls}"`);
    const variant = m[1] ?? "";
    const toSelector = VARIANT_SELECTORS[variant];
    if (!toSelector) throw new Error(`looks: unknown variant on solid fill class "${cls}"`);
    const escaped = cls.replace(/:/g, "\\:");
    byColor.set(m[2], [...(byColor.get(m[2]) ?? []), toSelector(escaped)]);
  }
  let css = "";
  for (const [color, selectors] of byColor) {
    css += `${indent}${scope} :is(${selectors.join(", ")}) { background-color: ${SOLID_FILLS[color]}; }\n`;
  }
  return css;
}

/** Pattern that finds solid-fill classes in source text. */
export const SOLID_FILL_PATTERN = new RegExp(
  `(?<![\\w:/-])((?:[a-z-]+:)?bg-(?:${[...new Set(Object.keys(SOLID_FILLS).map((k) => k.split("-")[0]))].join("|")})-(?:600|700|800|900))(?![\\w/-])`,
  "g"
);

/** The solid-fill classes used in one source file's text. */
export function findSolidFillClasses(source: string): string[] {
  return [...source.matchAll(SOLID_FILL_PATTERN)].map((m) => m[1]);
}

/**
 * Night-only rules that a colour variable cannot express.
 *
 * `ink` does two jobs in the app: a dark surface (`bg-ink`) and a dark text
 * colour (`text-ink`). On a dark palette the surface stays a deep colour, so
 * the text and border uses are sent to the palette's text colour instead.
 * A new token with two jobs needs a rule here; the contrast check in
 * `__tests__/looks.test.ts` and the browser audit are what catch a missing one.
 */
/** Solid fills in a status colour, in both spellings the app uses. */
const STATUS_FILLS = `:is(${["success", "warning", "error", "juniper", "link", "secondary", "accent"]
  .flatMap((t) => [`.bg-${t}`, `.bg-\\[var\\(--color-${t}\\)\\]`])
  .join(", ")})`;

export function nightRules(scope: string, indent = ""): string {
  const tint = (pct: number) => `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`;
  const rules: [string, string][] = [
    [".text-ink", "color: var(--color-text)"],
    [".text-ink\\/80", `color: ${tint(80)}`],
    [".border-ink", "border-color: var(--color-text)"],
    [".border-ink\\/40", `border-color: ${tint(40)}`],
    [".border-ink\\/30", `border-color: ${tint(30)}`],
    [".border-ink\\/15", `border-color: ${tint(15)}`],
    // `juniper-deep` is likewise both a ground and a text colour. As text on a
    // dark surface it becomes the bright juniper; on the fills that stay light
    // (white pills, the bright check circle) it keeps its deep green.
    [".text-juniper-deep:not(.bg-white):not(.bg-juniper-bright):not(.fm-btn-light)", "color: var(--color-juniper)"],
    // The status colours are bright on a dark palette, so text set on one of
    // them (the "You found it!" toast) is dark instead of white.
    [STATUS_FILLS, "color: var(--color-background)"],
    [`${STATUS_FILLS} .text-white`, "color: var(--color-background)"],
    // The brand fill is lime here, so every shade of white text inside one
    // (text-white, text-white/90) takes the dark on-primary colour.
    [':is(.bg-brand, .bg-brand-dark) [class*="text-white"]', "color: var(--look-on-primary)"],
  ];
  return rules.map(([sel, decl]) => `${indent}${scope} ${sel} { ${decl}; }\n`).join("");
}

/** The whole generated stylesheet. `solidFillClasses` comes from scanning src/. */
export function looksCss(solidFillClasses: readonly string[] = []): string {
  const night = [...paletteVars(PALETTES["teen-night"], SHAPES.teen), ...nightStockVars(PALETTES["teen-night"])];
  // On night the glow replaces the drop shadow under the main button.
  const nightVars = night.map(([k, v]): [string, string] => (k === "--shadow-cta" ? [k, "0 0 26px rgb(200 242 58 / 0.32)"] : [k, v]));
  // Frosted bars sit over bright cover art at night, so they are nearly solid.
  nightVars.push(["--look-glass", "94%"]);
  nightVars.push(...nightHeatVars());
  const auto = lookSelector("teen");
  const forcedNight = lookSelector("teen-night");
  return [
    "/* GENERATED by scripts/build-looks-css.mjs from src/lib/themes/looks.ts. Do not edit. */\n",
    block(lookSelector("classic"), paletteVars(PALETTES.classic, SHAPES.classic)),
    block(lookSelector("kid"), paletteVars(PALETTES.kid, SHAPES.kid)),
    block(`${auto},\n${lookSelector("teen-day")}`, paletteVars(PALETTES["teen-day"], SHAPES.teen)),
    block(forcedNight, nightVars),
    solidFillRules(solidFillClasses, forcedNight),
    nightRules(forcedNight),
    `@media (prefers-color-scheme: dark) {\n${block(auto, nightVars, "  ")}${solidFillRules(solidFillClasses, auto, "  ")}${nightRules(auto, "  ")}}\n`,
  ].join("\n");
}
