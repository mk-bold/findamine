import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** What people see with and without hunt building access. */

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/hunts/insights-panel", () => ({ default: () => null }));

import BuilderInvite from "@/components/hunts/builder-invite";
import { BuilderInviteCard, BuilderInviteLink, YourHunts } from "@/components/home/your-hunts";

const invite = (props: Parameters<typeof BuilderInvite>[0]) => renderToStaticMarkup(createElement(BuilderInvite, props));
const hunt = { id: "h1", title: "Creek walk", status: "published", stopCount: 4 };
const yours = (canBuild: boolean, hunts = [hunt]) =>
  renderToStaticMarkup(createElement(YourHunts, { hunts, total: hunts.length, canBuild }));

describe("invite-only page", () => {
  it("explains and offers a labelled code field, filled in from a link", () => {
    const html = invite({ reason: "no_grant", initialCode: "ABCD-EFGH-JKLM-NPQR" });
    expect(html).toContain("invite-only");
    expect(html).toContain('value="ABCD-EFGH-JKLM-NPQR"');
    const id = /<label for="([^"]+)"[^>]*>Invite code/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`id="${id}"`);
  });

  it("offers no code field to people a code can't help", () => {
    for (const reason of ["revoked", "ineligible", "unavailable"] as const) {
      expect(invite({ reason, initialCode: "ABCD" })).not.toContain("<input");
    }
    expect(invite({ reason: "revoked" })).toContain("unpublish and delete");
  });
});

describe("Home", () => {
  it("keeps a revoked person's hunts listed, and offers to create only with access", () => {
    expect(yours(false)).toContain("Creek walk");
    expect(yours(false)).not.toContain("/dashboard/hunts/new");
    expect(yours(false, [])).toBe("");
    expect(yours(true, [])).toContain("/dashboard/hunts/new");
  });

  it("gives players a plain text link to the invite page, not a card or a heading", () => {
    const html = renderToStaticMarkup(createElement(BuilderInviteLink));
    expect(html).toContain('href="/dashboard/hunts/new"');
    expect(html).toContain("Have a hunt building invite?");
    expect(html).not.toMatch(/<h\d|<section|rounded-card/);
  });

  it("points people who signed up to build at the invite page", () => {
    const html = renderToStaticMarkup(createElement(BuilderInviteCard));
    expect(html).toContain('href="/dashboard/hunts/new"');
    expect(html).toContain("invite");
  });
});
