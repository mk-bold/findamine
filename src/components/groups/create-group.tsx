"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/app/login/auth-client";
import { Button } from "@/components/ui/button";
import { groupNameProblem, tidyGroupName } from "@/lib/groups/group-name";
import { CARD, FIELD, GROUP_HEADING, GroupScreen } from "./group-screen";
import { SharingNotice } from "./sharing-notice";

/**
 * /groups/new: a name and the sharing notice. One button agrees and creates;
 * the group's first invite link is made straight after, so the next screen
 * is ready to share. If only the link fails, that screen offers to make one.
 */
export function CreateGroup({ sharingVersion }: { sharingVersion: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  function fail(message: string) {
    setError(message);
    setBusy(false);
    input.current?.focus();
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const tidied = tidyGroupName(name);
    const problem = groupNameProblem(tidied);
    if (problem) return fail(problem);
    setBusy(true);
    setError("");
    const result = await postJson(
      "/api/v1/groups",
      { name: tidied, sharing_version: sharingVersion },
      "We couldn't create the group. Please try again."
    );
    if (!result.ok) return fail(result.error);
    const { id: groupId } = result.data.group as { id: string };
    await postJson(`/api/v1/groups/${groupId}/invites`, {}, "");
    // Replace, so that Back from the new group doesn't return to this form.
    router.replace(`/groups/${groupId}/invite?new=1`);
  }

  return (
    <GroupScreen back={{ href: "/groups" }}>
      <h1 className={GROUP_HEADING}>Start a group</h1>
      <p className="m-0 mt-1 text-base text-themed-muted">Next you&apos;ll get a link to send to your people.</p>
      <form onSubmit={create} noValidate className={`${CARD} mt-5 flex flex-col gap-5 p-5`}>
        <div>
          <label htmlFor={id} className="mb-1 block text-base font-semibold text-themed-text">
            Group name
          </label>
          <input
            ref={input}
            id={id}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            autoComplete="off"
            enterKeyHint="done"
            placeholder="Saturday Trail Crew"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className={FIELD}
          />
          {error && (
            <p id={`${id}-error`} role="alert" className="m-0 mt-2 text-sm font-medium text-error">
              {error}
            </p>
          )}
        </div>
        <SharingNotice title="What the group will see about you" />
        <div>
          <Button type="submit" size="lg" block disabled={busy} aria-describedby="sharing-text">
            {busy ? "Creating…" : "Agree and create group"}
          </Button>
          <p className="m-0 mt-2 text-center text-sm text-themed-muted">Everyone who joins agrees to the same thing.</p>
        </div>
      </form>
    </GroupScreen>
  );
}
