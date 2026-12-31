"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createWorkspaceApi } from "@/lib/hunts/workspace/api";
import { keepCopy, takeAbandoned } from "@/lib/hunts/workspace/recovery";
import { WorkspaceStore, type WorkspaceState } from "@/lib/hunts/workspace/store";

export type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  /** Submitted, or building access is off: the hunt page explains and has the buttons. */
  | { kind: "read-only"; submitted: boolean }
  | { kind: "ready"; store: WorkspaceStore };

/** Loads the hunt, brings back unsaved work a closed tab left behind, and keeps saving until everything is sent. */
export function useWorkspaceStore(huntId: string, viewerId: string): { load: LoadState; reload: () => void } {
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let close: () => void = () => {};
    const start = async () => {
      const api = createWorkspaceApi(huntId);
      const loaded = await api.load();
      if (cancelled) return;
      if (!loaded.ok) return setLoad({ kind: "error", message: loaded.message });
      const hunt = loaded.value;
      if (hunt.status !== "draft" || !hunt.canBuild) return setLoad({ kind: "read-only", submitted: hunt.canBuild });
      const recovered = await takeAbandoned(viewerId, huntId).catch(() => null);
      const store = new WorkspaceStore(api, hunt, recovered);
      const stopCopying = keepCopy(store, viewerId, huntId, crypto.randomUUID());
      const stopWatching = watchLeaving(store);
      // Leaving by a link inside the app doesn't stop the script: finish saving, then let go.
      close = () =>
        void store.flush().finally(() => {
          stopCopying();
          stopWatching();
        });
      if (cancelled) return close();
      setLoad({ kind: "ready", store });
    };
    void start();
    return () => {
      cancelled = true;
      close();
    };
  }, [huntId, viewerId, attempt]);

  return {
    load,
    reload: () => {
      setLoad({ kind: "loading" });
      setAttempt((n) => n + 1);
    },
  };
}

/** Warns before closing with unsaved work, and saves straight away when the tab is hidden. */
function watchLeaving(store: WorkspaceStore): () => void {
  const warn = (e: BeforeUnloadEvent) => {
    if (!store.hasUnsaved()) return;
    void store.flush();
    e.preventDefault();
  };
  const hide = () => {
    if (document.visibilityState === "hidden") void store.flush();
  };
  window.addEventListener("beforeunload", warn);
  document.addEventListener("visibilitychange", hide);
  return () => {
    window.removeEventListener("beforeunload", warn);
    document.removeEventListener("visibilitychange", hide);
  };
}

export function useWorkspaceState(store: WorkspaceStore): WorkspaceState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
