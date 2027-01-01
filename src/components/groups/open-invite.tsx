"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { inviteCodeFrom, invitePath } from "@/lib/groups/invite-rules";
import { FIELD } from "./group-screen";

/** For someone holding an invite link that didn't open in the app: paste it and see the preview. */
export function OpenInvite() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const id = useId();

  function open(event: FormEvent) {
    event.preventDefault();
    const code = inviteCodeFrom(text);
    if (code) router.push(invitePath(code));
    else setError("That doesn't look like a group invite. Paste the whole link you were sent.");
  }

  return (
    <form onSubmit={open} noValidate>
      <label htmlFor={id} className="mb-1 block text-base font-semibold text-themed-text">
        Got an invite link?
      </label>
      <p id={`${id}-hint`} className="m-0 mb-3 text-sm text-themed-muted">
        Paste it here to see the group. You won&apos;t join until you say so.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError("");
          }}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Paste invite link"
          aria-describedby={`${id}-hint`}
          aria-invalid={error ? true : undefined}
          aria-errormessage={error ? `${id}-error` : undefined}
          className={`${FIELD} flex-1 basis-48`}
        />
        <Button type="submit" variant="secondary">
          Open invite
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
