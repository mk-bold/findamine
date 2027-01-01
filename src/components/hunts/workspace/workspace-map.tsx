"use client";

import dynamic from "next/dynamic";

/** Google Maps loads as its own chunk, in the browser only. */
export const WorkspaceMap = dynamic(() => import("./workspace-map-impl"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center bg-map-ground text-base text-themed-muted">Loading the map…</div>,
});
