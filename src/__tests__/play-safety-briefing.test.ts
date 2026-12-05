import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }) }));

import { HuntSafetyBriefing } from "@/components/play/hunt-safety-briefing";
import { SpeedGuard, readPassengerExpiry, writePassengerExpiry } from "@/components/play/speed-guard";
import { SunsetBanner } from "@/components/play/sunset-banner";
import { TERMS_PATH, TERMS_SAFETY_ANCHOR, TERMS_SAFETY_SECTION_TITLE } from "@/lib/constants/legal";
import {
  BRIEFING_COPY,
  SPEED_GUARD_COPY,
  SPEED_PASSENGER_TTL_MS,
  SUNSET_BANNER_TEXT,
  briefingLines,
  type BriefingFacts,
} from "@/lib/play/safety";

/** The briefing sheet (plan 8.2) and the in-play reminders (plan 8.6), as rendered. */

function render(el: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(el)
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

/** The visible text, tags removed. */
function text(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
}

const facts = (extra: Partial<BriefingFacts> = {}): BriefingFacts => ({
  hunt_title: "Old Town Loop",
  stop_count: 7,
  stops_with_notes: 2,
  hazard_lines: ["2 stops are near water."],
  daylight_only: true,
  dark: "before_finish",
  variant: "adult",
  ...extra,
});

const sheet = (f: BriefingFacts) => render(createElement(HuntSafetyBriefing, { facts: f, onAgree: vi.fn(), onNotNow: vi.fn() }));

describe("HuntSafetyBriefing, adult", () => {
  const html = sheet(facts());
  const words = text(html);

  it("is a full-screen modal sheet with its title as the label", () => {
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="hunt-safety-title"');
    expect(html).toContain("fixed inset-0");
    expect(words).toContain("Before you start: Old Town Loop");
  });

  it("uses the plan's wording, with the hunt-specific lines that apply", () => {
    expect(words).toContain("This hunt sends you to 7 real places. You decide how to get there safely.");
    expect(words).toContain("2 stops have safety notes from the creator. You'll see each one as you head there.");
    expect(words).toContain("2 stops are near water.");
    expect(words).toContain(
      "It will be dark before you finish. Stick to lit, busy places and bring a buddy, or come back in daylight."
    );
    expect(words).toContain('The creator marked this hunt "daylight only".');
    for (const rule of BRIEFING_COPY.rules) expect(words).toContain(rule);
    expect(words).not.toContain(BRIEFING_COPY.teenParent);
  });

  it("names the exact button in the sentence above it and links to the Terms and their safety section", () => {
    expect(words).toContain(
      `You play at your own risk. Findamine and the hunt's creator don't inspect or control these places. ` +
        `By tapping "I agree. Start the hunt", you agree to the Terms of Use, including ${TERMS_SAFETY_SECTION_TITLE}.`
    );
    expect(html).toContain(`href="${TERMS_PATH}"`);
    expect(html).toContain(`href="${TERMS_PATH}${TERMS_SAFETY_ANCHOR}"`);
    expect(html).toMatch(/<button[^>]*>I agree\. Start the hunt<\/button>/);
    expect(html).toMatch(/<button[^>]*>Not now<\/button>/);
  });

  it("leaves out the lines that don't apply", () => {
    const plain = text(sheet(facts({ stops_with_notes: 0, hazard_lines: [], daylight_only: false, dark: "none" })));
    expect(plain).not.toContain("safety note");
    expect(plain).not.toContain("dark");
    expect(plain).not.toContain("daylight only");
    expect(plain).toContain(BRIEFING_COPY.rules[0]);
  });

  it("says when it is already dark", () => {
    expect(text(sheet(facts({ dark: "now" })))).toContain(BRIEFING_COPY.darkNow);
  });

  it("includes active NWS weather advisories when provided", () => {
    const html = sheet(facts({ weather_alerts: ["Heat Advisory", "Red Flag Warning"] }));
    expect(text(html)).toContain("Weather advisory for this area: Heat Advisory, Red Flag Warning.");
    const childHtml = sheet(facts({ variant: "child", weather_alerts: ["Heat Advisory"] }));
    expect(text(childHtml)).toContain("Weather advisory for this area: Heat Advisory.");
    expect(briefingLines(facts({ variant: "child", weather_alerts: ["Heat Advisory"] }))).toEqual([]);
  });

  it("disables both buttons while the start request runs", () => {
    const busy = render(createElement(HuntSafetyBriefing, { facts: facts(), busy: true, onAgree: vi.fn(), onNotNow: vi.fn() }));
    expect(busy.match(/<button[^>]*disabled=""/g)).toHaveLength(2);
  });
});

describe("HuntSafetyBriefing, teen and child", () => {
  it("adds the parent line for teens", () => {
    expect(text(sheet(facts({ variant: "teen" })))).toContain(
      "Make sure a parent or guardian knows where you are going."
    );
  });

  it("gives children a reminder, not an agreement", () => {
    const html = sheet(facts({ variant: "child" }));
    const words = text(html);
    expect(words).toContain("Ready to explore?");
    for (const rule of BRIEFING_COPY.childRules) expect(words).toContain(rule);
    expect(html).toMatch(/<button[^>]*>A grown-up is with me\. Let's go!<\/button>/);
    expect(html).toMatch(/<button[^>]*>Not now<\/button>/);
    expect(words).not.toContain("I agree");
    expect(words).not.toContain("Terms of Use");
    expect(briefingLines(facts({ variant: "child" }))).toEqual([]);
  });
});

describe("copy rules", () => {
  it("has no dashes or semicolons joining clauses", () => {
    const all = [
      ...Object.values(BRIEFING_COPY).flatMap((v) =>
        typeof v === "function" ? [v("Hunt" as never) as string, v(1 as never) as string, v(3 as never) as string] : v
      ),
      ...Object.values(SPEED_GUARD_COPY),
      SUNSET_BANNER_TEXT,
    ].join("\n");
    expect(all).not.toMatch(/[–—;]/);
  });
});

describe("SpeedGuard", () => {
  it("covers the screen while navigating at vehicle speed", () => {
    const html = render(createElement(SpeedGuard, { active: true, vehicle: true, huntId: "h1", sessionId: "s1" }));
    expect(html).toContain('role="alertdialog"');
    expect(text(html)).toContain(SPEED_GUARD_COPY.message);
    expect(html).toMatch(/<button[^>]*>I'm a passenger<\/button>/);
    expect(html).toMatch(/<button[^>]*>Pause<\/button>/);
  });

  it("stays out of the way otherwise", () => {
    expect(render(createElement(SpeedGuard, { active: true, vehicle: false, huntId: "h1", sessionId: "s1" }))).toBe("");
    expect(render(createElement(SpeedGuard, { active: false, vehicle: true, huntId: "h1", sessionId: "s1" }))).toBe("");
  });

  it("expires I'm a passenger after 30 minutes", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    try {
      expect(SPEED_PASSENGER_TTL_MS).toBe(30 * 60 * 1000);
      const t0 = 1_700_000_000_000;
      writePassengerExpiry("k1", t0);
      expect(readPassengerExpiry("k1", t0 + SPEED_PASSENGER_TTL_MS - 1)).toBe(t0 + SPEED_PASSENGER_TTL_MS);
      expect(readPassengerExpiry("k1", t0 + SPEED_PASSENGER_TTL_MS)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("SunsetBanner", () => {
  const NYC = { lat: 40.7128, lng: -74.006 };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows once the sun has set during the session", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-21T22:00:00Z"));
    const html = render(createElement(SunsetBanner, { point: NYC, startedAt: "2026-12-21T20:00:00Z", sessionKey: "s1" }));
    expect(text(html)).toContain(SUNSET_BANNER_TEXT);
  });

  it("does not show in daylight, for a session begun after dark, or without a point", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-21T19:00:00Z"));
    expect(render(createElement(SunsetBanner, { point: NYC, startedAt: "2026-12-21T18:00:00Z", sessionKey: "s1" }))).toBe("");
    vi.setSystemTime(Date.parse("2026-12-21T23:00:00Z"));
    expect(render(createElement(SunsetBanner, { point: NYC, startedAt: "2026-12-21T22:00:00Z", sessionKey: "s1" }))).toBe("");
    expect(render(createElement(SunsetBanner, { point: null, startedAt: "2026-12-21T20:00:00Z", sessionKey: "s1" }))).toBe("");
  });
});
