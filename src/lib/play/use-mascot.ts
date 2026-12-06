"use client";

import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_MASCOT, MASCOT_STORAGE_KEY, parseMascot, serializeMascot, type MascotChoice } from "@/lib/play/mascot";

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedChoice: MascotChoice = DEFAULT_MASCOT;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(MASCOT_STORAGE_KEY);
  } catch {
    // Storage blocked (private mode, embedded webview): use the default.
    return null;
  }
}

function getSnapshot(): MascotChoice {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedChoice = parseMascot(raw);
  }
  return cachedChoice;
}

const getServerSnapshot = () => DEFAULT_MASCOT;

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === MASCOT_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** The player's mascot, stored only on this device. */
export function useMascot(): [MascotChoice, (next: MascotChoice) => void] {
  const choice = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const setChoice = useCallback((next: MascotChoice) => {
    try {
      window.localStorage.setItem(MASCOT_STORAGE_KEY, serializeMascot(next));
    } catch {
      // Not persisted when storage is blocked; the session keeps the default.
    }
    listeners.forEach((l) => l());
  }, []);
  return [choice, setChoice];
}
