import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const h = vi.hoisted(() => ({ path: "/x", access: { canBuild: true, reason: "granted" }, viewer: { id: "me", role: "adult" } as null | { id: string; role: string } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  usePathname: () => h.path,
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
import { HideInWorkspace } from "@/components/hunts/workspace/hide-in-workspace";
import { saveLabel, WorkspaceHeader } from "@/components/hunts/workspace/workspace-header";
import { CHALLENGE_KINDS } from "@/lib/hunts/workspace/challenge-kinds";
import { stop } from "./support/workspace";

const html = (element: ReactElement) => renderToStaticMarkup(element).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const noop = () => {};

beforeEach(() => {
  h.access = { canBuild: true, reason: "granted" };
  h.viewer = { id: "me", role: "adult" };
  installDouble({ hunts: [], legal_acceptances: [] });
  return () => vi.unstubAllEnvs();
});

/** Everyone the release rule has to tell apart. `preview` marks who gets in while the flag is off. */
const PEOPLE = [
  { who: "admin", viewer: { id: "me", role: "admin" }, access: { canBuild: true, reason: "staff" }, preview: true },
  { who: "researcher", viewer: { id: "me", role: "researcher" }, access: { canBuild: true, reason: "staff" }, preview: false },
  { who: "adult with a grant", viewer: { id: "me", role: "adult" }, access: { canBuild: true, reason: "granted" }, preview: false },
] as const;

describe("who gets the new builder", () => {
  const build = () => BuildHuntPage({ params: Promise.resolve({ id: "h1" }) });
  const start = (query: Record<string, string> = {}) => NewHuntPage({ searchParams: Promise.resolve(query) });
  /** The screens and links on a page, without rendering the big forms. */
  const parts = (node: unknown): string[] => {
    if (Array.isArray(node)) return node.flatMap(parts);
    if (typeof node === "string") return [node];
    if (!isValidElement<{ children?: unknown }>(node)) return [];
    const name = typeof node.type === "function" ? [node.type.name] : [];
    return [...name, ...parts(node.props.children)];
  };
  const as = (person: { viewer: typeof h.viewer; access: typeof h.access }) => Object.assign(h, { viewer: person.viewer, access: person.access });
  const flag = (on: boolean) => vi.stubEnv("FINDAMINE_HUNT_WORKSPACE_ENABLED", on ? "1" : "");
  const LINK = "Try the new builder";

  it.each(PEOPLE)("flag off, $who", async (person) => {
    flag(false);
    as(person);
    const first = parts(await start());
    expect(first).toContain("NewHuntForm");
    expect(first.includes(LINK)).toBe(person.preview);
    expect(parts(await start({ form: "workspace" })).includes("StartHunt")).toBe(person.preview);
    if (person.preview) expect(isValidElement(await build())).toBe(true);
    else await expect(build()).rejects.toThrow("NOT_FOUND");
  });

  it.each(PEOPLE)("flag on, $who", async (person) => {
    flag(true);
    as(person);
    expect(parts(await start())).toContain("StartHunt");
    expect(parts(await start({ form: "full" }))).toEqual(expect.arrayContaining(["NewHuntForm", LINK]));
    expect(isValidElement(await build())).toBe(true);
  });

  it.each([true, false])("signed out, flag on: %s", async (on) => {
    flag(on);
    as({ viewer: null, access: { canBuild: false, reason: "ineligible" } });
    await expect(build()).rejects.toThrow("NOT_FOUND");
    for (const query of [{}, { form: "workspace" }]) {
      const page = parts(await start(query as Record<string, string>));
      expect(page).not.toContain("StartHunt");
      expect(page).not.toContain(LINK);
    }
  });

  it("flag on: sends someone without building access back to the hunt page", async () => {
    flag(true);
    as({ viewer: { id: "me", role: "adult" }, access: { canBuild: false, reason: "revoked" } });
    await expect(build()).rejects.toThrow("REDIRECT /dashboard/hunts/h1");
  });

  it("leads back to the old screens", () => {
    const header = html(createElement(WorkspaceHeader, { huntId: "h1", title: "T", save: { kind: "saved" }, canUndo: false, settingsOpen: false, previewing: false, canPreview: true, toFix: 2, toWalk: null, onTitle: noop, onUndo: noop, onToggleSettings: noop, onTogglePreview: noop, onShowShortcuts: noop, onWriteWithAi: noop, onShowFixes: noop }));
    expect(header).toMatch(/href="\/dashboard\/hunts\/h1"[^>]*>Hunt page</);
  });
});

describe("the sponsor card", () => {
  const shown = (path: string) => {
    h.path = path;
    return html(createElement(HideInWorkspace, null, "Sponsored")) === "Sponsored";
  };

  it("is left out of the workspace and nowhere else", () => {
    expect(shown("/dashboard/hunts/h1/build")).toBe(false);
    for (const path of ["/dashboard", "/dashboard/hunts", "/dashboard/hunts/new", "/dashboard/hunts/h1", "/dashboard/hunts/h1/build/more", "/hunts/h1/build"]) expect(shown(path), path).toBe(true);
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
