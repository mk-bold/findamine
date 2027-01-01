"use client";

import { useCallback, useEffect, useState } from "react";
import { requestJson, type PostResult } from "@/app/login/auth-client";

/** Where one load for a group screen stands. */
export type GroupLoad<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  /** The account may not use this (403). `message` is the API's own wording. */
  | { status: "blocked"; message: string }
  /** No such group, or not one this person is in: the two are never told apart. */
  | { status: "missing" }
  | { status: "signed_out" }
  /** `message` is null when the server only knows that it failed. */
  | { status: "error"; message: string | null };

const FAILED = "We couldn't load this. Please try again.";

export function toGroupLoad<T>(result: PostResult): GroupLoad<T> {
  if (result.ok) return { status: "ready", data: result.data as T };
  if (result.status === 401) return { status: "signed_out" };
  if (result.status === 403) return { status: "blocked", message: result.error };
  if (result.status === 404) return { status: "missing" };
  return { status: "error", message: result.status >= 500 ? null : result.error };
}

/**
 * GET one of the group routes. `reload` fetches again behind what is on
 * screen, after a change; `retry` starts over from the loading state.
 */
export function useGroupLoad<T>(path: string): { load: GroupLoad<T>; reload: () => void; retry: () => void } {
  const [load, setLoad] = useState<GroupLoad<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    requestJson("GET", path, undefined, FAILED).then((result) => {
      if (!cancelled) setLoad(toGroupLoad<T>(result));
    });
    return () => {
      cancelled = true;
    };
  }, [path, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const retry = useCallback(() => {
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { load, reload, retry };
}
