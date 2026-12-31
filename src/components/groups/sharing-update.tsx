"use client";

import { useState } from "react";
import { postJson } from "@/app/login/auth-client";
import { Button } from "@/components/ui/button";
import { GROUP_SHARING_VERSION } from "@/lib/groups/sharing-notice";
import { CARD } from "./group-screen";
import { SharingNotice } from "./sharing-notice";

/** For a member whose agreement isn't to the current notice: read it and agree, or leave things as they are. */
export function SharingUpdate({ groupId, onAgreed }: { groupId: string; onAgreed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function agree() {
    setBusy(true);
    setError("");
    const result = await postJson(
      `/api/v1/groups/${groupId}/sharing`,
      { sharing_version: GROUP_SHARING_VERSION },
      "We couldn't save that. Please try again."
    );
    if (result.ok) return onAgreed();
    setBusy(false);
    setError(result.error);
  }

  return (
    <div className={`${CARD} mt-4 flex flex-col gap-3 p-4`}>
      <SharingNotice title="Please check what this group sees" />
      <p className="m-0 text-sm text-themed-muted">
        Until you agree, members see only what your profile settings already allow.
      </p>
      {error && (
        <p role="alert" className="m-0 text-sm font-medium text-error">
          {error}
        </p>
      )}
      <Button onClick={agree} disabled={busy} aria-describedby="sharing-text" className="sm:self-start">
        {busy ? "Saving…" : "I agree to share this"}
      </Button>
    </div>
  );
}
