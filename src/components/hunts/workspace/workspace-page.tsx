"use client";

import { ButtonLink, Button } from "@/components/ui/button";
import { useWorkspaceStore } from "./use-workspace-store";
import { Workspace } from "./workspace";

/** Loads a hunt into the workspace, or says why it can't be edited here. */
export default function WorkspacePage({ huntId, viewerId, creatorPro }: { huntId: string; viewerId: string; creatorPro: boolean }) {
  const { load, reload } = useWorkspaceStore(huntId, viewerId);
  if (load.kind === "ready") return <Workspace store={load.store} creatorPro={creatorPro} />;
  if (load.kind === "loading") {
    return (
      <main className="mx-auto max-w-xl px-5 py-16">
        <p role="status" className="m-0 text-lg text-themed-muted">Opening your hunt…</p>
      </main>
    );
  }
  return (
    <main className="mx-auto flex max-w-xl flex-col items-start gap-5 px-5 py-16">
      {load.kind === "error" ? (
        <>
          <p role="alert" className="m-0 text-lg">{load.message}</p>
          <Button variant="secondary" onClick={reload}>Try again</Button>
        </>
      ) : (
        <>
          <h1 className="m-0 font-[family-name:var(--font-display)] text-3xl font-semibold">
            {load.submitted ? "This hunt has been submitted" : "You can't edit this hunt right now"}
          </h1>
          <p className="m-0 text-base">
            {load.submitted
              ? "Its stops and settings are locked while people can play it. To change them, unpublish it on the hunt page first. It goes through review again after that."
              : "You need hunt building access to change it."}
          </p>
          <ButtonLink href={`/dashboard/hunts/${huntId}`}>Open the hunt page</ButtonLink>
        </>
      )}
    </main>
  );
}
