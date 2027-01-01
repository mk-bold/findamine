"use client";

import { useCallback, useEffect, useState } from "react";
import { shortcutFor, type ShortcutAction } from "@/lib/hunts/workspace/shortcuts";

const OFF_KEY = "fm-builder-shortcuts-off";
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "file", "color"]);

/** Anything that uses letters itself: text boxes, menus, and whatever is inside a dialog. */
function takesLetters(target: EventTarget | null): boolean {
  if (document.querySelector("dialog[open], [aria-modal='true']")) return true;
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  return target.isContentEditable || target.closest("textarea, select, [role='textbox'], [role='menu'], [role='listbox'], [role='combobox'], [role='dialog']") !== null;
}

function readOff(): boolean {
  try {
    return window.localStorage.getItem(OFF_KEY) === "1";
  } catch {
    return false; // storage blocked: shortcuts stay on
  }
}

/** Listens for the builder's shortcuts. The single letters can be turned off, and this browser remembers that. */
export function useShortcuts(run: (action: ShortcutAction) => void): { lettersOn: boolean; setLettersOn: (on: boolean) => void } {
  const [lettersOn, setOn] = useState(() => !readOff());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const { key, ctrlKey, metaKey, altKey, shiftKey, repeat, isComposing } = e;
      const action = shortcutFor({ key, ctrlKey, metaKey, altKey, shiftKey, repeat, isComposing, typing: takesLetters(e.target) }, lettersOn);
      if (!action) return;
      e.preventDefault();
      run(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, lettersOn]);
  const setLettersOn = useCallback((on: boolean) => {
    setOn(on);
    try {
      if (on) window.localStorage.removeItem(OFF_KEY);
      else window.localStorage.setItem(OFF_KEY, "1");
    } catch {
      // Storage blocked: the choice lasts until the page is closed.
    }
  }, []);
  return { lettersOn, setLettersOn };
}
