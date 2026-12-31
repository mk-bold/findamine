import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const h = vi.hoisted(() => ({ access: { canBuild: true, reason: "granted" }, viewer: { id: "me", role: "adult" } as null | { id: string; role: string } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  usePathname: () => "/x",
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));
vi.mock("@/lib/hunts/viewer-builder-access", () => ({ getViewerBuilderAccess: async () => h.access }));
vi.mock("@/lib/auth/viewer", () => ({ getViewerRow: async () => h.viewer }));
vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});

import { installDouble } from "@/__tests__/support/supabase-double";
import BuildHuntPage from "@/app/(app)/dashboard/hunts/[id]/build/page";
import NewHuntPage from "@/app/(app)/dashboard/hunts/new/page";
import { ConflictList, FixList } from "@/components/hunts/workspace/fix-list";
import { StopEditor } from "@/components/hunts/workspace/stop-editor";
import { StopList } from "@/components/hunts/workspace/stop-list";
import { saveLabel } from "@/components/hunts/workspace/workspace-header";
import { CHALLENGE_KINDS } from "@/lib/hunts/workspace/challenge-kinds";
import { stop } from "./support/workspace";

const html = (element: ReactElement) => renderToStaticMarkup(element).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const noop = () => {};

beforeEach(() => {
  h.access = { canBuild: true, reason: "granted" };
  installDouble({ hunts: [], legal_acceptances: [] });
  return () => vi.unstubAllEnvs();
});

describe("the release flag on the pages", () => {
  const build = () => BuildHuntPage({ params: Promise.resolve({ id: "h1" }) });
  const start = (query: Record<string, string> = {}) => NewHuntPage({ searchParams: Promise.resolve(query) });
  const childName = (page: unknown) => {
    const child = isValidElement<{ children?: unknown }>(page) ? page.props.children : null;
    return isValidElement(child) ? (child.type as { name?: string }).name : null;
  };

  it("off: the workspace doesn't exist and Create a hunt is the old form", async () => {
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "");
    await expect(build()).rejects.toThrow("NOT_FOUND");
    expect(childName(await start())).toBe("NewHuntForm");
  });

  it("on: Create a hunt asks for a place, and the full form is still there", async () => {
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "1");
    expect(childName(await start())).toBe("StartHunt");
    expect(childName(await start({ form: "full" }))).toBe("NewHuntForm");
    expect(isValidElement(await build())).toBe(true);
  });

  it("on: sends someone without building access back to the hunt page", async () => {
    vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", "1");
    h.access = { canBuild: false, reason: "revoked" };
    await expect(build()).rejects.toThrow("REDIRECT /dashboard/hunts/h1");
  });
});

describe("stop list", () => {
  const list = (canArrange: boolean) =>
    html(createElement(StopList, { stops: [stop("a"), stop("b")], selectedId: "a", toFix: new Map([["b", 2]]), canArrange, adding: false, onSelect: noop, onMove: noop, onToggleAdd: noop }));

  it("can be reordered with named buttons, and the ends say they can't go further", () => {
    const out = list(true);
    expect(out).toMatch(/aria-label="Move Place a up" aria-disabled="true"/);
    expect(out).toMatch(/aria-label="Move Place a down" aria-disabled="false"/);
    expect(out).toContain("2 to fix");
    expect(out).toContain("Ready");
  });

  it("offers no arranging when stops are frozen", () => {
    expect(list(false)).not.toMatch(/Move |Add a stop|draggable="true"/);
  });
});

describe("stop editor", () => {
  const editor = (type: (typeof CHALLENGE_KINDS)[number]["value"], over = {}) =>
    html(createElement(StopEditor, {
      stop: stop("a", { challenge: { type } }), number: 1, total: 2, canArrange: true, checks: [], problems: [], onPart: noop, onMovePin: noop, onDuplicate: noop, onRemove: noop, onNext: noop, ...over,
    }));

  it("has place, clue, three hints and every kind of challenge", () => {
    const out = editor("photo_observation");
    for (const label of ["Place", "Clue", "Hint 1", "Hint 2", "Hint 3", ...CHALLENGE_KINDS.map((k) => k.label)]) expect(out).toContain(label);
  });

  it("shows the answer boxes that fit the kind of challenge", () => {
    expect(editor("multiple_choice")).toContain("Answer 1 is right");
    expect(editor("sorting_ordering")).toContain("Item 1");
    expect(editor("numeric_entry")).toContain("A plain number");
    expect(editor("audio_response")).toContain("Any recording completes");
  });

  it("opens the safety section and says why when the place couldn't be saved", () => {
    const out = editor("photo_observation", { problems: [{ key: "a:place", stopId: "a", part: "place", value: "", message: "This pin is on a highway." }] });
    expect(out).toContain("This pin is on a highway.");
    expect(out).toContain("Safety note");
  });
});

describe("messages", () => {
  it("names unsaved changes and shows both sides of a conflict", () => {
    const fixes = html(createElement(FixList, { stops: [stop("a")], checks: [], problems: [{ key: "k", stopId: "a", part: "clue", value: "", message: "Blocked." }], onGo: noop, onGoToProblem: noop }));
    expect(fixes).toContain("Not saved. Stop 1:");
    const conflict = html(createElement(ConflictList, { stops: [stop("a")], conflicts: [{ key: "a:clue", stopId: "a", part: "clue", theirs: { clue: "Their clue", hints: [] } }], onResolve: noop }));
    expect(conflict).toContain("Stop 1's clue and hints also changed somewhere else.");
    expect(conflict).toContain("Their clue");
    expect(conflict).toContain("Keep mine");
  });

  it("never says saved unless everything is", () => {
    expect(saveLabel({ kind: "saved" })).toBe("All changes saved");
    for (const save of [{ kind: "pending" }, { kind: "saving" }, { kind: "blocked" }, { kind: "failed", message: "", retrying: true }, { kind: "locked", message: "" }] as const) {
      expect(saveLabel(save)).not.toMatch(/^All|^Saved/);
    }
  });
});
