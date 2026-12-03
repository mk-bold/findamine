import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Safety coverage added when the new terms shipped (2026-12-03):
 *   - a visible "Report unsafe spot" control on every stop of the map screen,
 *     two taps to flag (the button, then the reason), sending the same stop
 *     safety report as the More menu;
 *   - a one-line placement reminder in the stop editor;
 *   - FindBot's "check every stop" reminder on the AI-built hunt preview;
 *   - the terms and privacy text with no draft placeholders left.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }), usePathname: () => "/play/h1" }));

import { ReportProblem, REPORT_UNSAFE_LABEL, SKIP_HINT, STOP_SAFETY_THANKS } from "@/components/play/report-problem";
import { ThumbZone } from "@/components/play/thumb-zone";
import { STOP_PLACEMENT_REMINDER } from "@/lib/safety/hazards";
import { STOP_SAFETY_LABELS } from "@/lib/safety/stop-reports";
import { BRIEFING_COPY } from "@/lib/play/safety";
import type { StopHints } from "@/lib/play/use-stop-hints";
import type { StopFlow } from "@/lib/play/use-stop-flow";
import type { Find } from "@/lib/play/play-types";
import PrivacyPolicyPage from "@/app/privacy/page";
import TermsOfUsePage from "@/app/terms/page";

function render(el: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

const noop = () => {};
const asyncNoop = async () => {};
const hints: StopHints = {
  clueHintText: "",
  clueHintLevel: 0,
  clueHintTotal: 0,
  clueHintsUnavailable: false,
  canRequestClueHint: true,
  requestClueHint: asyncNoop,
  hintText: "",
  hintLevel: 0,
  hintRated: false,
  requestHint: asyncNoop,
  rateHint: asyncNoop,
  resetHints: noop,
};

const find = {
  id: "11111111-1111-4111-8111-111111111111",
  sort_order: 0,
  started_at: null,
  open: true,
  clue_text: "Find the old bell.",
  hot_cold_enabled: true,
  scaffolding_level: null,
  reading_check: null,
  locations: { name: "Bell tower", latitude: null, longitude: null, radius_meters: 30, safety_notes: null },
} as unknown as Find;

function flowAt(step: string): StopFlow {
  return {
    step,
    locationConsent: "granted",
    setLocationConsent: noop,
    handleCheckIn: asyncNoop,
    handleClueRead: noop,
    hints,
    photoCheckIn: null,
  } as unknown as StopFlow;
}

describe("Report unsafe spot on the map screen", () => {
  it("is a visible button with its own label, not hidden behind a menu", () => {
    const html = render(createElement(ReportProblem, { targetId: find.id, variant: "unsafe" }));
    expect(html).toContain(REPORT_UNSAFE_LABEL);
    expect(html).toContain("<button");
    expect(html).not.toContain("Report a problem");
  });

  it("shows on every stop, at the clue and while walking there", () => {
    for (const step of ["clue", "navigate"]) {
      const html = render(createElement(ThumbZone, { find, flow: flowAt(step) }));
      expect(html).toContain(REPORT_UNSAFE_LABEL);
    }
  });

  it("is not drawn when there is no stop to report", () => {
    const html = render(createElement(ThumbZone, { find: undefined, flow: flowAt("clue") }));
    expect(html).not.toContain(REPORT_UNSAFE_LABEL);
  });

  it("offers only the three place reasons the safety queue and the auto-hold use", () => {
    const src = readFileSync(join(process.cwd(), "src/components/play/report-problem.tsx"), "utf8");
    expect(src).toContain("unsafeOnly ? SAFETY_CATEGORIES");
    expect(Object.keys(STOP_SAFETY_LABELS)).toEqual(["unsafe_place", "private_property", "closed_changed"]);
  });

  it("uses plain words with no em dashes", () => {
    for (const text of [REPORT_UNSAFE_LABEL, STOP_SAFETY_THANKS, SKIP_HINT, STOP_PLACEMENT_REMINDER, ...BRIEFING_COPY.rules]) {
      expect(text).not.toMatch(/[—–]/);
    }
  });
});

describe("creator reminders", () => {
  it("names the places a stop must never go", () => {
    for (const word of ["public", "private homes", "construction", "rooftops", "rail lines", "water"]) {
      expect(STOP_PLACEMENT_REMINDER).toContain(word);
    }
    expect(STOP_PLACEMENT_REMINDER.length).toBeLessThanOrEqual(140);
  });

  it("shows the placement reminder in the stop editor and FindBot's reminder on the AI hunt preview", () => {
    const editor = readFileSync(join(process.cwd(), "src/components/hunts/find-editor.tsx"), "utf8");
    expect(editor).toContain("{STOP_PLACEMENT_REMINDER}");
    const form = readFileSync(join(process.cwd(), "src/components/hunts/new-hunt-form.tsx"), "utf8");
    expect(form).toContain("aiResult.safety_reminder");
  });
});

describe("shipped legal text", () => {
  // Visible text only: Tailwind class names carry square brackets too.
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const terms = text(render(createElement(TermsOfUsePage)));
  const privacy = text(render(createElement(PrivacyPolicyPage)));

  it("has no draft placeholders or attorney notes left", () => {
    for (const text of [terms, privacy]) {
      expect(text).not.toMatch(/\[[^\]]+\]/);
      expect(text).not.toMatch(/attorney/i);
    }
  });

  it("tells players how to flag a stop and that two reports hide it", () => {
    expect(terms).toContain("Report unsafe spot");
    expect(terms).toContain("When two different players report a stop as unsafe or private, we hide it");
  });

  it("names heights, construction and going alone among the risks", () => {
    for (const word of ["heights", "construction sites", "going alone"]) expect(terms).toContain(word);
  });

  it("does not promise a notice period the app cannot give", () => {
    expect(terms).not.toMatch(/days before it takes effect/);
  });

  it("names OpenRouter and the opt-in AI photo check", () => {
    expect(privacy).toContain("OpenRouter");
    expect(privacy).toContain("AI photo check");
    expect(privacy).toContain("Teen and children's photos are never sent");
  });
});
