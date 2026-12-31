"use client";

import { useId, useState, type FormEvent } from "react";
import { postJson, requestJson } from "@/app/login/auth-client";
import { Button } from "@/components/ui/button";
import { memberName, shortDate } from "@/lib/groups/abilities";
import { groupNameProblem, tidyGroupName } from "@/lib/groups/group-name";
import type { GroupDetail } from "@/lib/groups/read";
import { ConfirmAction } from "./confirm-action";
import { CARD, FIELD } from "./group-screen";

export function RenameGroup({ group, onDone }: { group: GroupDetail["group"]; onDone: (message: string) => void }) {
  const [name, setName] = useState(group.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useId();
  const tidied = tidyGroupName(name);

  async function save(event: FormEvent) {
    event.preventDefault();
    const problem = groupNameProblem(tidied);
    if (problem) return setError(problem);
    if (busy || tidied === group.name) return;
    setBusy(true);
    setError("");
    const result = await requestJson("PATCH", `/api/v1/groups/${group.id}`, { name: tidied }, "We couldn't save the name. Please try again.");
    setBusy(false);
    if (result.ok) onDone(`The group is now called ${tidied}.`);
    else setError(result.error);
  }

  return (
    <form onSubmit={save} noValidate className={`${CARD} p-5`}>
      <label htmlFor={id} className="mb-1 block text-base font-semibold text-themed-text">
        Group name
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError("");
          }}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${FIELD} flex-1 basis-48`}
        />
        <Button type="submit" disabled={busy || tidied === group.name}>
          {busy ? "Saving…" : "Save name"}
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="m-0 mt-2 text-sm font-medium text-error">
          {error}
        </p>
      )}
    </form>
  );
}

export function HandOver({ detail, onDone }: { detail: GroupDetail; onDone: (message: string) => void }) {
  const [chosen, setChosen] = useState("");
  const id = useId();
  const others = detail.members.filter((m) => !m.is_you);
  const next = others.find((m) => m.member_id === chosen);

  if (others.length === 0) {
    return <p className="m-0 text-base text-themed-muted">There&apos;s nobody here to hand it to right now.</p>;
  }

  async function transfer(): Promise<string | null> {
    if (!next) return "Choose who should own the group.";
    const result = await postJson(
      `/api/v1/groups/${detail.group.id}/transfer`,
      { member_id: next.member_id },
      "We couldn't hand the group over. Please try again."
    );
    if (!result.ok) return result.error;
    onDone(`${memberName(next)} now owns the group. You're a moderator.`);
    return null;
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <label htmlFor={id} className="mb-1 block text-sm font-semibold text-themed-text">
          New owner
        </label>
        <select id={id} value={next ? chosen : ""} onChange={(e) => setChosen(e.target.value)} className={FIELD}>
          <option value="">Choose a member</option>
          {others.map((m) => (
            <option key={m.member_id} value={m.member_id}>
              {memberName(m)} (joined {shortDate(m.joined_at)})
            </option>
          ))}
        </select>
      </div>
      <ConfirmAction
        key={chosen}
        label="Hand over the group"
        question={`Make ${next ? memberName(next) : "them"} the owner?`}
        confirmLabel="Hand it over"
        busyLabel="Handing over…"
        danger={false}
        disabled={!next}
        onConfirm={transfer}
        className="sm:self-start"
      >
        They&apos;ll run the group from now on, and only they can give it back. You&apos;ll stay as a moderator.
      </ConfirmAction>
    </div>
  );
}

export function ArchiveGroup({ groupId, onArchived }: { groupId: string; onArchived: () => void }) {
  async function archive(): Promise<string | null> {
    const result = await postJson(`/api/v1/groups/${groupId}/archive`, {}, "We couldn't archive the group. Please try again.");
    if (!result.ok) return result.error;
    onArchived();
    return null;
  }
  return (
    <ConfirmAction
      label="Archive the group"
      question="Archive this group for everyone?"
      confirmLabel="Archive it"
      busyLabel="Archiving…"
      onConfirm={archive}
      className="sm:self-start"
    >
      It leaves everyone&apos;s list and its invite links stop working. This can&apos;t be undone.
    </ConfirmAction>
  );
}
