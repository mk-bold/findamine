/**
 * The builder's keyboard shortcuts.
 *
 * Single letters with no Ctrl, Alt or Command: those combinations belong to
 * browsers and screen readers. A screen reader in browse mode takes single
 * letters for itself before the page sees them, every command also has a
 * button, and the letters can be turned off in the help (WCAG 2.1.4).
 */

export type ShortcutAction = "next" | "previous" | "add" | "duplicate" | "preview" | "undo" | "help";

export interface Shortcut {
  action: ShortcutAction;
  /** The letter or sign to press. */
  key: string;
  label: string;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { action: "next", key: "J", label: "Next stop" },
  { action: "previous", key: "K", label: "Previous stop" },
  { action: "add", key: "A", label: "Add a stop, or cancel adding" },
  { action: "duplicate", key: "D", label: "Duplicate this stop" },
  { action: "preview", key: "P", label: "Preview as a player, or go back to editing" },
  { action: "undo", key: "Ctrl Z", label: "Undo. In a text box, the browser's own undo" },
  { action: "help", key: "?", label: "Show this list" },
];

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  /** The press went to something that takes text, or to an open menu or dialog. */
  typing: boolean;
}

const LETTERS = new Map(SHORTCUTS.filter((s) => s.action !== "undo").map((s) => [s.key.toLowerCase(), s.action]));
const REPEATABLE: ReadonlySet<ShortcutAction> = new Set(["next", "previous", "undo"]);

function actionOf(press: KeyPress, lettersOn: boolean): ShortcutAction | null {
  const key = press.key.toLowerCase();
  if (press.altKey) return null;
  if (press.ctrlKey || press.metaKey) return key === "z" && !press.shiftKey ? "undo" : null;
  // "?" needs Shift on most keyboards; a letter with Shift is left alone.
  if (!lettersOn || (press.shiftKey && key !== "?")) return null;
  return LETTERS.get(key) ?? null;
}

export function shortcutFor(press: KeyPress, lettersOn: boolean): ShortcutAction | null {
  if (press.typing || press.isComposing) return null;
  const action = actionOf(press, lettersOn);
  return action && (!press.repeat || REPEATABLE.has(action)) ? action : null;
}
