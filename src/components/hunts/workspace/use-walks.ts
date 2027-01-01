"use client";

import { useCallback, useEffect, useState } from "react";
import type { Point, StopWalk, WalkState } from "@/lib/hunts/walk";

export type WalkChange = { notes: string } | { position: Point & { accuracy: number | null } } | { self: true };
export type WalkReply = { ok: true } | { ok: false; message: string };

const OFFLINE = "Couldn't reach Findamine. Try again when you have signal.";

/** Which stops have been walked, and their notes. Null until loaded; read again when the page is looked at again. */
export function useWalks(huntId: string) {
  const [state, setState] = useState<WalkState | null>(null);
  const url = `/api/v1/hunts/${encodeURIComponent(huntId)}/walk`;

  useEffect(() => {
    let live = true;
    const load = async () => {
      const res = await fetch(url, { cache: "no-store" }).catch(() => null);
      const data = res?.ok ? ((await res.json().catch(() => null)) as WalkState | null) : null;
      if (live && data && Array.isArray(data.stops)) setState(data);
    };
    // Someone may have walked it on a phone while this was open on a computer.
    const back = () => {
      if (document.visibilityState === "visible") void load();
    };
    void load();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", back);
    };
  }, [url]);

  const record = useCallback(
    async (findId: string, change: WalkChange): Promise<WalkReply> => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ find_id: findId, ...change }),
      }).catch(() => null);
      if (!res) return { ok: false, message: OFFLINE };
      const data = (await res.json().catch(() => null)) as { stop?: StopWalk; error?: string } | null;
      const stop = data?.stop;
      if (!res.ok || !stop) return { ok: false, message: data?.error ?? "That didn't save. Try again." };
      setState((old) => ({ needsWalk: old?.needsWalk ?? true, stops: [...(old?.stops ?? []).filter((s) => s.findId !== findId), stop] }));
      return { ok: true };
    },
    [url]
  );

  return { walks: state, record };
}
