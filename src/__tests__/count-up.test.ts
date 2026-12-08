import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/hooks/use-reduced-motion", () => ({ useReducedMotion: () => reduced.value }));

import { CountUp } from "@/components/ui/count-up";

const render = (value: number) => renderToStaticMarkup(createElement(CountUp, { value, className: "n" }));

describe("CountUp", () => {
  beforeEach(() => {
    reduced.value = false;
  });

  it("prints the final number as plain text when motion is reduced", () => {
    reduced.value = true;
    // No animated span to fall out of step: the number is the text itself.
    expect(render(1213)).toBe('<span class="n">1,213</span>');
  });

  it("shows zero as zero when motion is reduced", () => {
    reduced.value = true;
    expect(render(0)).toBe('<span class="n">0</span>');
  });

  it("counts up from zero otherwise, with the real total for screen readers", () => {
    const html = render(213);
    expect(html).toContain('<span aria-hidden="true">0</span>');
    expect(html).toContain('<span class="sr-only">213</span>');
  });
});
