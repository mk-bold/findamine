import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, FailureKind, WorkspaceApi } from "@/lib/hunts/workspace/api";
import { addStop, moveStop, removeStop, setHunt, setPart } from "@/lib/hunts/workspace/edits";
import { keepCopy, takeAbandoned } from "@/lib/hunts/workspace/recovery";
import { MERGED_NOTICE, RECOVERED_NOTICE, SAVE_DELAY_MS, SAVE_MAX_WAIT_MS, WorkspaceStore } from "@/lib/hunts/workspace/store";
import type { SavedHunt } from "@/lib/hunts/workspace/types";
import { draftOf, idsOf, savedHunt, stop } from "./support/workspace";

/**
 * The autosave, against a stand-in for the hunt API that keeps versions the
 * way the real one does. hunt-workspace-routes.test.ts runs the same store
 * against the real routes.
 */
function fakeServer(initial: SavedHunt) {
  let hunt = initial;
  let version = 100;
  const rows = new Map<string, Record<string, unknown>>();
  const failures: Array<{ on: string; kind: FailureKind; message: string }> = [];
  const calls: string[] = [];
  let hold: Promise<void> | null = null;

  const attempt = async <T>(name: string, run: () => ApiResult<T>): Promise<ApiResult<T>> => {
    calls.push(name);
    if (hold) await hold;
    const at = failures.findIndex((f) => name.startsWith(f.on));
    if (at >= 0) {
      const [{ kind, message }] = failures.splice(at, 1);
      return { ok: false, kind, message };
    }
    return run();
  };
  const stale = { ok: false, kind: "stale", message: "changed" } as const;
  const next = () => `v${++version}`;
  const api: WorkspaceApi = {
    load: () => attempt("load", () => ({ ok: true, value: hunt })),
    updateHunt: (from, changes) =>
      attempt("hunt", () => {
        if (from !== hunt.version) return stale;
        const title = typeof changes.title === "string" ? changes.title : hunt.hunt.title;
        hunt = { ...hunt, version: next(), hunt: { ...hunt.hunt, title } };
        return { ok: true, value: { version: hunt.version, hunt: hunt.hunt, metadata: hunt.metadata, center: null } };
      }),
    createStop: (id) =>
      attempt(`create ${id}`, () => {
        const blank = stop(id, { place: { name: "", lat: null, lng: null } });
        const made = { value: blank, version: next(), metadata: {} };
        hunt = { ...hunt, stops: [...hunt.stops, made] };
        return { ok: true, value: made };
      }),
    updateStop: (id, from, changes) =>
      attempt(`update ${id} ${Object.keys(changes).join()}`, () => {
        const found = hunt.stops.find((s) => s.value.id === id);
        if (!found || found.version !== from) return stale;
        const place = rows.get(String(changes.location_id));
        const value = {
          ...found.value,
          ...(typeof changes.clue_text === "string" ? { clue: { ...found.value.clue, clue: changes.clue_text } } : {}),
          ...(place ? { place: { ...found.value.place, name: String(place.name), lat: Number(place.latitude), lng: Number(place.longitude) } } : {}),
        };
        const updated = { ...found, value, version: next() };
        hunt = { ...hunt, stops: hunt.stops.map((s) => (s === found ? updated : s)) };
        return { ok: true, value: updated };
      }),
    removeStop: (id, from) =>
      attempt(`remove ${id}`, () => {
        if (hunt.stops.find((s) => s.value.id === id)?.version !== from) return stale;
        hunt = { ...hunt, stops: hunt.stops.filter((s) => s.value.id !== id) };
        return { ok: true, value: null };
      }),
    reorder: (order, expected) =>
      attempt("reorder", () => {
        if (hunt.stops.map((s) => s.value.id).join() !== expected.join()) return stale;
        hunt = { ...hunt, stops: order.map((id) => ({ ...hunt.stops.find((s) => s.value.id === id)!, version: next() })) };
        return { ok: true, value: Object.fromEntries(hunt.stops.map((s) => [s.value.id, s.version])) };
      }),
    createRow: (table, row) =>
      attempt(`row ${table}`, () => {
        const id = `${table}-${rows.size + 1}`;
        rows.set(id, row);
        return { ok: true, value: id };
      }),
  };
  return {
    api, calls, rows,
    get hunt() { return hunt; },
    /** Another tab or person changes the hunt. */
    elsewhere(change: (h: SavedHunt) => SavedHunt) { hunt = change(hunt); },
    fail(on: string, kind: FailureKind, message = "No.") { failures.push({ on, kind, message }); },
    pause() {
      let resume = () => {};
      hold = new Promise((resolve) => (resume = resolve));
      return () => {
        hold = null;
        resume();
      };
    },
  };
}

const clue = (id: string, text: string) => (d: ReturnType<typeof draftOf>) => setPart(d, id, "clue", { clue: text });
const setup = (hunt = savedHunt([stop("a"), stop("b")])) => {
  const server = fakeServer(hunt);
  const store = new WorkspaceStore(server.api, hunt);
  const clueOf = (id: string) => server.hunt.stops.find((s) => s.value.id === id)?.value.clue.clue;
  const kind = () => store.getState().save.kind;
  return { server, store, clueOf, kind };
};
const settle = () => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS + 50);

beforeEach(() => {
  vi.useFakeTimers();
  return () => vi.useRealTimers();
});

describe("autosave", () => {
  it("saves once after typing pauses, and says saved only when the server has it", async () => {
    const { server, store, clueOf, kind } = setup();
    for (const text of ["L", "Lo", "Look"]) {
      store.edit(clue("a", text), { group: "x" });
      await vi.advanceTimersByTimeAsync(100);
      expect(kind()).toBe("pending");
    }
    await settle();
    expect(server.calls).toEqual(["update a clue_text,clue_hints"]);
    expect(clueOf("a")).toBe("Look");
    expect(kind()).toBe("saved");
  });

  it("saves someone who never stops typing", async () => {
    const { store, clueOf } = setup();
    for (let i = 0; i * 200 < SAVE_MAX_WAIT_MS + 400; i++) {
      store.edit(clue("a", `text ${i}`), { group: "x" });
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(clueOf("a")).toMatch(/^text/);
  });

  it("keeps what was typed while a save was on its way, and sends it next", async () => {
    const { server, store, clueOf, kind } = setup();
    const resume = server.pause();
    store.edit(clue("a", "First"));
    await settle();
    expect(kind()).toBe("saving");
    store.edit(clue("a", "First and second"));
    resume();
    await vi.advanceTimersByTimeAsync(10);
    expect(clueOf("a")).toBe("First");
    expect(kind()).toBe("pending");
    expect(store.getState().draft.stops[0].clue.clue).toBe("First and second");
    await settle();
    expect(clueOf("a")).toBe("First and second");
    expect(kind()).toBe("saved");
  });

  it("never runs two saves at once, however often it is asked", async () => {
    const { server, store } = setup();
    store.edit(clue("a", "One"));
    const resume = server.pause();
    const all = [store.flush(), store.flush(), store.flush()];
    store.edit(clue("b", "Two"));
    resume();
    await Promise.all(all);
    await settle();
    expect(server.calls).toEqual(["update a clue_text,clue_hints", "update b clue_text,clue_hints"]);
  });

  it("creates a stop, fills it in and puts it in place", async () => {
    const { server, store, clueOf, kind } = setup();
    store.edit((d) => moveStop(clue("n", "New clue")(addStop(d, "n", { lat: 1, lng: 2, name: "Fountain" })), "n", 0), { select: "n" });
    await settle();
    expect(kind()).toBe("saved");
    expect(server.hunt.stops.map((s) => s.value.id)).toEqual(["n", "a", "b"]);
    expect(server.hunt.stops[0].value.place).toMatchObject({ name: "Fountain", lat: 1, lng: 2 });
    expect(clueOf("n")).toBe("New clue");
  });
});

describe("when saving fails", () => {
  it("says so, keeps the work, and tries again by itself", async () => {
    const { server, store, clueOf, kind } = setup();
    server.fail("update", "unreachable", "Couldn't reach Findamine.");
    store.edit(clue("a", "Keep me"));
    await settle();
    expect(store.getState().save).toEqual({ kind: "failed", message: "Couldn't reach Findamine.", retrying: true });
    expect(store.hasUnsaved()).toBe(true);
    await vi.advanceTimersByTimeAsync(2_100);
    expect(clueOf("a")).toBe("Keep me");
    expect(kind()).toBe("saved");
    expect(store.hasUnsaved()).toBe(false);
  });

  it("doesn't make the row twice when only the second half failed", async () => {
    const { server, store } = setup();
    server.fail("update", "unreachable");
    store.edit((d) => setPart(d, "a", "place", { name: "Clock" }));
    await settle();
    await vi.advanceTimersByTimeAsync(2_100);
    expect(server.calls.filter((c) => c === "row locations")).toHaveLength(1);
    expect(server.hunt.stops[0].value.place.name).toBe("Clock");
  });

  it("waits for the writer when signed out", async () => {
    const { server, store, kind } = setup();
    server.fail("update", "signed-out");
    store.edit(clue("a", "x"));
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.calls).toHaveLength(1);
    await store.retry();
    expect(kind()).toBe("saved");
  });

  it("reports a refused part by name, saves the others, and tries again once it changes", async () => {
    const { server, store, clueOf, kind } = setup();
    server.fail("row locations", "refused", "This pin is on a highway.");
    store.edit((d) => setPart(clue("a", "Fine")(d), "a", "place", { lat: 41 }));
    await settle();
    expect(clueOf("a")).toBe("Fine");
    expect(kind()).toBe("blocked");
    expect(store.getState().problems).toMatchObject([{ stopId: "a", part: "place", message: "This pin is on a highway." }]);
    const calls = server.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.calls).toHaveLength(calls);
    store.edit((d) => setPart(d, "a", "place", { lat: 42 }));
    await settle();
    expect(kind()).toBe("saved");
    expect(store.getState().problems).toEqual([]);
  });

  it("stops saving once the hunt has been submitted somewhere else", async () => {
    const { server, store, kind } = setup();
    server.fail("update", "locked", "Submitted.");
    store.edit(clue("a", "Too late"));
    await settle();
    expect(kind()).toBe("locked");
    store.edit(clue("a", "Even later"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.calls).toHaveLength(1);
    expect(store.getState().draft.stops[0].clue.clue).toBe("Too late");
  });
});

describe("two tabs on one hunt", () => {
  const twoTabs = () => {
    const hunt = savedHunt([stop("a"), stop("b")]);
    const server = fakeServer(hunt);
    return { server, one: new WorkspaceStore(server.api, hunt), two: new WorkspaceStore(server.api, hunt) };
  };

  it("keeps both when they change different stops or different parts", async () => {
    const { server, one, two } = twoTabs();
    one.edit(clue("a", "From one"));
    two.edit((d) => setPart(d, "a", "place", { name: "From two" }));
    await settle();
    expect(server.hunt.stops[0].value).toMatchObject({ clue: { clue: "From one" }, place: { name: "From two" } });
    expect(two.getState()).toMatchObject({ notice: MERGED_NOTICE, save: { kind: "saved" } });
  });

  it("never overwrites the other tab's text: it asks, then does what was chosen", async () => {
    for (const keep of ["mine", "theirs"] as const) {
      const { server, one, two } = twoTabs();
      one.edit(clue("a", "From one"));
      await settle();
      two.edit(clue("a", "From two"));
      await settle();
      expect(server.hunt.stops[0].value.clue.clue).toBe("From one");
      expect(two.getState().save.kind).toBe("blocked");
      expect(two.hasUnsaved()).toBe(true);
      expect(two.getState().draft.stops[0].clue.clue).toBe("From two");
      two.resolve("a:clue", keep);
      await settle();
      const winner = keep === "mine" ? "From two" : "From one";
      expect(server.hunt.stops[0].value.clue.clue).toBe(winner);
      expect(two.getState().draft.stops[0].clue.clue).toBe(winner);
      expect(two.getState().save.kind).toBe("saved");
    }
  });

  it("doesn't put stops back in an order based on an old list", async () => {
    const { server, one, two } = twoTabs();
    one.edit((d) => addStop(d, "c", { lat: 1, lng: 1, name: "C" }));
    await settle();
    two.edit((d) => moveStop(d, "a", 1));
    await settle();
    expect(server.hunt.stops.map((s) => s.value.id).sort()).toEqual(["a", "b", "c"]);
    expect(idsOf(two.getState().draft)).toEqual(server.hunt.stops.map((s) => s.value.id));
  });

  it("can't undo its way back over the other tab's change", async () => {
    const { server, one, two } = twoTabs();
    two.edit(clue("b", "Mine"));
    await settle();
    one.edit(clue("a", "Theirs"));
    await settle();
    two.edit((d) => setPart(d, "a", "place", { name: "Clock" }));
    await settle();
    while (two.getState().canUndo) two.undo();
    await settle();
    expect(server.hunt.stops[0].value.clue.clue).toBe("Theirs");
  });
});

describe("undo", () => {
  it("undoes a run of typing as one step, and each other change separately", () => {
    const { store } = setup();
    for (const text of ["a", "ab", "abc"]) store.edit(clue("a", text), { group: "a:clue" });
    store.edit((d) => moveStop(d, "a", 1));
    store.undo();
    expect(idsOf(store.getState().draft)).toEqual(["a", "b"]);
    expect(store.getState().draft.stops[0].clue.clue).toBe("abc");
    store.undo();
    expect(store.getState().draft.stops[0].clue.clue).toBe("");
    expect(store.getState().canUndo).toBe(false);
  });

  it("saves the undone state, including a stop that was already removed on the server", async () => {
    const { server, store, kind } = setup();
    store.edit((d) => removeStop(d, "a"), { select: "b" });
    await settle();
    expect(server.hunt.stops).toHaveLength(1);
    store.undo();
    await settle();
    expect(server.hunt.stops.map((s) => s.value.id)).toEqual(["a", "b"]);
    expect(store.getState().selectedId).toBe("a");
    expect(kind()).toBe("saved");
  });

  it("renames the hunt back", async () => {
    const { server, store } = setup();
    store.edit((d) => setHunt(d, { title: "New" }));
    await settle();
    expect(server.hunt.hunt.title).toBe("New");
    store.undo();
    await settle();
    expect(server.hunt.hunt.title).toBe("A hunt");
  });
});

describe("work left behind by a closed tab", () => {
  class MemoryStorage {
    private readonly items = new Map<string, string>();
    get length() { return this.items.size; }
    key(i: number) { return [...this.items.keys()][i] ?? null; }
    getItem(k: string) { return this.items.get(k) ?? null; }
    setItem(k: string, v: string) { this.items.set(k, v); }
    removeItem(k: string) { this.items.delete(k); }
    clear() { this.items.clear(); }
  }
  const browser = () => {
    const held = new Set<string>();
    const locks = {
      request: async (name: string, run: () => Promise<void>) => {
        held.add(name);
        await run();
        held.delete(name);
      },
      query: async () => ({ held: [...held].map((name) => ({ name })), pending: [] }),
    };
    return { env: { storage: new MemoryStorage() as unknown as Storage, locks: locks as unknown as LockManager }, held };
  };
  beforeEach(() => {
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    return () => vi.unstubAllGlobals();
  });

  it("is offered to the next tab, merged with what the server has now", async () => {
    const { env, held } = browser();
    const { server, store } = setup();
    keepCopy(store, "me", "hunt", "tab1", env);
    server.fail("update", "signed-out"); // so the old tab doesn't save it by itself
    store.edit(clue("a", "Unsaved words"));
    await settle();
    expect(await takeAbandoned("me", "hunt", env)).toBeNull(); // the tab is still open
    await settle();
    held.clear(); // it crashes
    server.elsewhere((h) => ({ ...h, stops: h.stops.map((s) => (s.value.id === "b" ? { ...s, version: "v9", value: { ...s.value, clue: { ...s.value.clue, clue: "Newer" } } } : s)) }));
    expect(await takeAbandoned("someone-else", "hunt", env)).toBeNull();
    const left = await takeAbandoned("me", "hunt", env);
    const reopened = new WorkspaceStore(server.api, server.hunt, left);
    expect(reopened.getState().notice).toBe(RECOVERED_NOTICE);
    expect(reopened.getState().draft.stops.map((s) => s.clue.clue)).toEqual(["Unsaved words", "Newer"]);
    await settle();
    expect(server.hunt.stops.map((s) => s.value.clue.clue)).toEqual(["Unsaved words", "Newer"]);
    expect(await takeAbandoned("me", "hunt", env)).toBeNull();
  });

  it("leaves nothing in the browser once everything is saved", async () => {
    const { env } = browser();
    const { store } = setup();
    keepCopy(store, "me", "hunt", "tab1", env);
    store.edit(clue("a", "Words"));
    await vi.advanceTimersByTimeAsync(300);
    expect(env.storage.length).toBe(1);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS + 500);
    expect(env.storage.length).toBe(0);
  });
});
