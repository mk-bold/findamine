import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SAFETY_REMINDER, SAFETY_TIPS, MAX_SAFETY_NOTES_LENGTH, normalizeSafetyNotes } from "@/lib/play/safety";
import { SafetyReminder, SafetyTipList, StopSafetyNote } from "@/components/play/safety-tips";

/** Static markup with HTML entities decoded, so copy can be matched as written. */
function render(el: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(el)
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

// The per-hunt briefing that replaced the one-time notice (version 1) is
// tested in play-safety-start.test.ts and play-safety-briefing.test.ts.

describe("normalizeSafetyNotes", () => {
  it("returns null for empty or non-string input", () => {
    expect(normalizeSafetyNotes(undefined)).toBeNull();
    expect(normalizeSafetyNotes(null)).toBeNull();
    expect(normalizeSafetyNotes(42)).toBeNull();
    expect(normalizeSafetyNotes("   ")).toBeNull();
  });

  it("trims and caps the note", () => {
    expect(normalizeSafetyNotes("  Use the crosswalk.  ")).toBe("Use the crosswalk.");
    expect(normalizeSafetyNotes("x".repeat(MAX_SAFETY_NOTES_LENGTH + 50))).toHaveLength(MAX_SAFETY_NOTES_LENGTH);
  });
});

describe("SAFETY_TIPS", () => {
  it("covers traffic, vehicles, private property, laws, daylight and kids", () => {
    const text = SAFETY_TIPS.map((t) => t.text).join(" ").toLowerCase();
    for (const topic of ["cars", "driving", "private property", "laws", "daylight", "buddy", "adult"]) {
      expect(text).toContain(topic);
    }
  });
});

describe("SafetyReminder and StopSafetyNote", () => {
  it("shows the walking reminder", () => {
    expect(render(createElement(SafetyReminder))).toContain(SAFETY_REMINDER);
  });

  it("shows a creator's stop note", () => {
    const html = render(createElement(StopSafetyNote, { notes: "Stay off the grass near the pond." }));
    expect(html).toContain("Safety note for this stop");
    expect(html).toContain("Stay off the grass near the pond.");
  });

  it("renders nothing without a note", () => {
    expect(render(createElement(StopSafetyNote, { notes: null }))).toBe("");
    expect(render(createElement(StopSafetyNote, { notes: "   " }))).toBe("");
    expect(render(createElement(StopSafetyNote, { notes: undefined }))).toBe("");
  });

  it("escapes note text rather than rendering it as HTML", () => {
    const html = renderToStaticMarkup(createElement(StopSafetyNote, { notes: "<img src=x onerror=alert(1)>" }));
    expect(html).not.toContain("<img");
  });

  it("renders the tip list for the hunt page", () => {
    const html = render(createElement(SafetyTipList));
    expect(html.match(/<li/g)).toHaveLength(SAFETY_TIPS.length);
  });
});

// PublishSafetyCheck (now the 9-item checklist) is tested in
// creator-safety-publish.test.ts.
