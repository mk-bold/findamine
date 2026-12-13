"use client";

import { useEffect } from "react";
import { getOutbox } from "@/lib/offline/outbox-client";

/**
 * Mounted once in the root layout: starts the outbox on app load, so answers
 * and survey taps saved during a lost signal are sent as soon as the app
 * opens, comes back online or returns to the foreground. Renders nothing.
 */
export function OutboxRunner() {
  useEffect(() => {
    getOutbox();
  }, []);
  return null;
}
