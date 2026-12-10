import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The legal shell carries the Back control, which reads the router.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }) }));

import SafetyPage, { metadata as safetyMetadata } from "@/app/safety/page";
import CreatorGuidelinesPage, { metadata as guidelinesMetadata } from "@/app/creators/guidelines/page";
import LegalLinks from "@/components/legal/legal-links";
import {
  CREATOR_GUIDELINES_PATH,
  PRIVACY_PATH,
  REMOVAL_REQUEST_PATH,
  SAFETY_PATH,
  TERMS_CREATOR_ANCHOR,
  TERMS_PATH,
  TERMS_SAFETY_ANCHOR,
} from "@/lib/constants/legal";

/** Static markup with HTML entities decoded, so copy can be matched as written. */
function render(el: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(el)
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

/** The visible text: tags dropped. */
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ");

/** Section headings, in order. */
const headings = (html: string) => [...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);

const safetyHtml = render(createElement(SafetyPage));
const guidelinesHtml = render(createElement(CreatorGuidelinesPage));

describe("/safety: How to play safely", () => {
  it("has the six sections of plan 8.5, each with an anchor", () => {
    expect(headings(safetyHtml)).toEqual([
      "1. Before you go",
      "2. On the way",
      "3. At a stop",
      "4. Playing with kids",
      "5. In an emergency",
      "6. How to report a stop",
    ]);
    for (const id of ["before", "on-the-way", "at-a-stop", "kids", "emergency", "report"]) {
      expect(safetyHtml).toContain(`id="${id}"`);
    }
  });

  it("covers the plan's before-you-go list and the emergency number", () => {
    const text = textOf(safetyHtml);
    for (const phrase of ["Charge your phone", "Tell someone", "sunset", "shoes", "water", "Call 911"]) {
      expect(text).toContain(phrase);
    }
  });

  it("links to the terms' safety rules, the removal request and the creator guidelines", () => {
    expect(safetyHtml).toContain(`href="${TERMS_PATH}${TERMS_SAFETY_ANCHOR}"`);
    expect(safetyHtml).toContain(`href="${REMOVAL_REQUEST_PATH}"`);
    expect(safetyHtml).toContain(`href="${CREATOR_GUIDELINES_PATH}"`);
  });

  it("has a title and a canonical URL", () => {
    expect(safetyMetadata.title).toBe("How to Play Safely");
    expect(safetyMetadata.alternates?.canonical).toBe(`https://findamine.app${SAFETY_PATH}`);
  });
});

describe("/creators/guidelines: Creator guidelines", () => {
  it("has the 11 headings of plan 7.2, then grades (D18) and moving a stop", () => {
    expect(headings(guidelinesHtml)).toEqual([
      "1. Your job as a creator",
      "2. Good places for stops",
      "3. Places to avoid",
      "4. Getting there",
      "5. Challenges",
      "6. Time of day and weather",
      "7. Safety notes",
      "8. Kids and teens",
      "9. FindBot",
      "10. Test it",
      "11. Keep it current",
      "12. Hunts used for a grade",
      "13. If someone asks you to move a stop",
    ]);
  });

  it("tells a teacher grading a hunt to offer another way to complete it (D18)", () => {
    expect(textOf(guidelinesHtml)).toMatch(/If you use a hunt for a grade, offer another way to complete the activity/);
  });

  it("says reviewers do not visit stops, and FindBot has not seen them", () => {
    const text = textOf(guidelinesHtml);
    expect(text).toContain("they do not visit your stops");
    expect(text).toContain("never seen your stops");
  });

  it("links to the creator rules in the terms, the removal request and the safety page", () => {
    expect(guidelinesHtml).toContain(`href="${TERMS_PATH}${TERMS_CREATOR_ANCHOR}"`);
    expect(guidelinesHtml).toContain(`href="${REMOVAL_REQUEST_PATH}"`);
    expect(guidelinesHtml).toContain(`href="${SAFETY_PATH}"`);
  });

  it("has a title and a canonical URL", () => {
    expect(guidelinesMetadata.title).toBe("Creator Guidelines");
    expect(guidelinesMetadata.alternates?.canonical).toBe(`https://findamine.app${CREATOR_GUIDELINES_PATH}`);
  });
});

describe.each([
  ["safety", safetyHtml],
  ["guidelines", guidelinesHtml],
])("%s page copy", (_name, html) => {
  it("uses no em or en dashes and no semicolons in its text", () => {
    const text = textOf(html);
    expect(text).not.toMatch(/[–—]/);
    expect(text).not.toContain(";");
  });
});

describe("footer links", () => {
  it("adds safety, creator guidelines and the removal request to privacy and terms", () => {
    const html = render(createElement(LegalLinks));
    for (const href of [PRIVACY_PATH, TERMS_PATH, SAFETY_PATH, CREATOR_GUIDELINES_PATH, REMOVAL_REQUEST_PATH]) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(textOf(html)).toContain("How to play safely");
  });

  it("names the company with a same-tab link to its site", () => {
    const html = render(createElement(LegalLinks));
    expect(html).toContain('<a href="https://agenticlearning.one" class="inline-flex min-h-8 items-center underline underline-offset-2 hover:text-gray-700">Agentic Learning</a>');
    expect(html).not.toContain('target="_blank"');
    expect(textOf(html).replace(/\s+/g, " ")).toContain("An Agentic Learning LLC product");
  });
});
