"use client";

import Link from "next/link";
import { Button, ButtonLink } from "@/components/ui/button";
import { workspacePath } from "@/lib/hunts/workspace/defaults";
import { useWorkspaceStore } from "./use-workspace-store";
import { Walk } from "./walk";

/** Loads a hunt for walking, or says why it can't be walked. */
export default function WalkPage({ huntId, viewerId }: { huntId: string; viewerId: string }) {
  const { load, reload } = useWorkspaceStore(huntId, viewerId);
  if (load.kind === "ready") return <Walk store={load.store} />;
  return (
    <main className="mx-auto flex max-w-xl flex-col items-start gap-5 px-5 py-12 text-themed-text">
      {load.kind === "loading" && <p role="status" className="m-0 text-lg text-themed-muted">Opening your hunt…</p>}
      {load.kind === "error" && (
        <>
          <p role="alert" className="m-0 text-lg">{load.message}</p>
          <Button variant="secondary" onClick={reload}>Try again</Button>
        </>
      )}
      {load.kind === "read-only" && (
        <>
          <p className="m-0 text-lg">{load.submitted ? "This hunt has been submitted, so there is nothing left to walk." : "You need hunt building access to walk this hunt."}</p>
          <ButtonLink href={`/dashboard/hunts/${huntId}`}>Open the hunt page</ButtonLink>
        </>
      )}
      {load.kind !== "read-only" && (
        <Link href={workspacePath(huntId)} className="inline-flex min-h-11 items-center font-semibold text-link underline">Open the builder instead</Link>
      )}
    </main>
  );
}
