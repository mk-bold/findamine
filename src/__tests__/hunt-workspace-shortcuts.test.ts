import { describe, expect, it } from "vitest";
import { SHORTCUTS, shortcutFor, type KeyPress } from "@/lib/hunts/workspace/shortcuts";

const press = (key: string, over: Partial<KeyPress> = {}): KeyPress => ({
  key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, typing: false, ...over,
});

describe("builder shortcuts", () => {
  it("does what the help says", () => {
    expect(["j", "k", "a", "d", "p"].map((k) => shortcutFor(press(k), true))).toEqual(["next", "previous", "add", "duplicate", "preview"]);
    expect(shortcutFor(press("?", { shiftKey: true }), true)).toBe("help");
    expect(shortcutFor(press("J"), true)).toBe("next"); // caps lock
    expect(SHORTCUTS.map((s) => s.action).sort()).toEqual(["add", "duplicate", "help", "next", "preview", "previous", "undo"]);
  });

  it("never fires while typing, undo included", () => {
    for (const key of ["j", "k", "a", "d", "p", "?"]) expect(shortcutFor(press(key, { typing: true }), true), key).toBeNull();
    expect(shortcutFor(press("z", { ctrlKey: true, typing: true }), true)).toBeNull();
    expect(shortcutFor(press("a", { isComposing: true }), true)).toBeNull();
  });

  it("leaves browser and screen-reader combinations alone", () => {
    for (const key of ["j", "k", "a", "d", "p"]) {
      for (const mod of ["ctrlKey", "metaKey", "altKey", "shiftKey"] as const) expect(shortcutFor(press(key, { [mod]: true }), true), `${mod}+${key}`).toBeNull();
    }
    expect(shortcutFor(press("z", { ctrlKey: true, shiftKey: true }), true)).toBeNull();
    expect(shortcutFor(press("z", { ctrlKey: true, altKey: true }), true)).toBeNull();
  });

  it("undoes with Ctrl or Command, and the single keys can be turned off", () => {
    expect(shortcutFor(press("z", { ctrlKey: true }), false)).toBe("undo");
    expect(shortcutFor(press("z", { metaKey: true }), true)).toBe("undo");
    for (const key of ["j", "a", "?"]) expect(shortcutFor(press(key), false)).toBeNull();
  });

  it("holding a key moves through stops but doesn't pile up copies", () => {
    expect(shortcutFor(press("j", { repeat: true }), true)).toBe("next");
    for (const key of ["a", "d", "p", "?"]) expect(shortcutFor(press(key, { repeat: true }), true), key).toBeNull();
  });
});
