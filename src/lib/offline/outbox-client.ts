"use client";

import { useSyncExternalStore } from "react";
import { Outbox, startAutoRetry, type OutboxItem } from "@/lib/offline/outbox";

/**
 * The page's one outbox (lib/offline/outbox.ts), saved in localStorage and
 * retried automatically from the first time anything asks for it. The root
 * layout's OutboxRunner asks on every app load, so anything left from an
 * earlier visit is sent as soon as the app opens.
 */

let instance: Outbox | null = null;

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getOutbox(): Outbox {
  if (instance) return instance;
  instance = new Outbox({
    storage: safeLocalStorage(),
    fetch: (input, init) => window.fetch(input, init),
    isOnline: () => typeof navigator === "undefined" || navigator.onLine !== false,
  });
  startAutoRetry(instance, { win: window, doc: document });
  return instance;
}

/** Account deleted: anything still waiting must not be sent later as the next person. */
export function clearOutbox(): void {
  try {
    getOutbox().clear();
  } catch {
    // Nothing to clear outside a browser.
  }
}

/**
 * Sign-out: one last try (at most a few seconds, while the session is still
 * valid) to send what is waiting, then forget the rest so it is never sent
 * later as the next person to sign in on this phone.
 */
export async function sendPendingThenClear(maxWaitMs = 4_000): Promise<void> {
  try {
    const outbox = getOutbox();
    if (outbox.pending().length > 0) {
      await Promise.race([outbox.flush(true), new Promise((resolve) => setTimeout(resolve, maxWaitMs))]);
    }
  } catch {
    // Signing out must never be blocked by this.
  }
  clearOutbox();
}

const EMPTY: readonly OutboxItem[] = [];

function subscribe(onChange: () => void): () => void {
  return getOutbox().subscribe((e) => {
    if (e.type === "changed") onChange();
  });
}

/** Items waiting to send (re-renders when the list changes). Empty on the server. */
export function useOutboxPending(): readonly OutboxItem[] {
  return useSyncExternalStore(
    subscribe,
    () => getOutbox().pending(),
    () => EMPTY
  );
}

/** "1 item waiting to send" / "3 items waiting to send". */
export function pendingText(count: number): string {
  return `${count} ${count === 1 ? "item" : "items"} waiting to send`;
}

export const QUEUED_ANSWER_MESSAGE = "No signal. Your answer is saved on this phone and will send automatically.";
export const QUEUED_SURVEY_MESSAGE = "No signal. This is saved on this phone and will send automatically.";
