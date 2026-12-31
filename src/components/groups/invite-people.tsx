"use client";

import { useEffect, useId, useRef, useState } from "react";
import { postJson, requestJson } from "@/app/login/auth-client";
import { Button, ButtonLink } from "@/components/ui/button";
import { groupAbilities, shortDate } from "@/lib/groups/abilities";
import { INVITE_DEFAULT_DAYS, INVITE_LIFETIMES_DAYS } from "@/lib/groups/invite-rules";
import type { ListedInvite } from "@/lib/groups/invites";
import type { GroupDetail } from "@/lib/groups/read";
import { useGroupLoad } from "@/lib/groups/use-group-load";
import { ConfirmAction } from "./confirm-action";
import { CARD, FIELD, GROUP_HEADING, GroupLoadState, GroupScreen, SECTION_HEADING } from "./group-screen";
import { ShareLink } from "./share-link";

const LIFETIME_LABEL: Readonly<Record<number, string>> = { 1: "1 day", 7: "7 days", 30: "30 days" };

/** /groups/[id]/invite: send a link, make another, turn one off (the API calls that cancelling). Also where creating a group ends (`justCreated`). */
export function InvitePeople({ groupId, justCreated = false }: { groupId: string; justCreated?: boolean }) {
  const path = `/api/v1/groups/${groupId}`;
  const group = useGroupLoad<GroupDetail>(path);
  const invites = useGroupLoad<{ invites: ListedInvite[] }>(`${path}/invites`);
  const back = { href: `/groups/${groupId}` };

  if (group.load.status !== "ready") {
    return (
      <GroupScreen back={back}>
        <GroupLoadState load={group.load} retry={group.retry} what="your invite link" skeleton={<InviteSkeleton />} />
      </GroupScreen>
    );
  }
  const { group: details } = group.load.data;
  if (!groupAbilities(details).invite) {
    return (
      <GroupScreen back={back}>
        <h1 className={GROUP_HEADING}>Invite people</h1>
        <p className="m-0 mt-2 text-base text-themed-muted">
          {details.status === "active"
            ? "Invite links come from the group's owner or a moderator. Ask one of them to send one."
            : "This group is archived, so nobody new can join."}
        </p>
      </GroupScreen>
    );
  }
  return (
    <GroupScreen back={back}>
      <h1 className={GROUP_HEADING}>{justCreated ? `${details.name} is ready` : "Invite people"}</h1>
      <p className="m-0 mt-1 text-base text-themed-muted [overflow-wrap:anywhere]">
        {justCreated ? "Now send this link to the people you want in it." : `Send a link to anyone you want in ${details.name}.`}
      </p>
      {invites.load.status === "ready" ? (
        <InviteLinks path={path} invites={invites.load.data.invites} reload={invites.reload} />
      ) : (
        <div className="mt-5">
          <GroupLoadState load={invites.load} retry={invites.retry} what="your invite link" skeleton={<LinkSkeleton />} />
        </div>
      )}
      {justCreated && (
        <ButtonLink href={`/groups/${groupId}`} variant="secondary" block className="mt-5">
          Go to the group
        </ButtonLink>
      )}
    </GroupScreen>
  );
}

function madeBy({ created_by: maker }: ListedInvite): string {
  if (maker.is_you) return " Made by you.";
  return maker.name ? ` Made by ${maker.name}.` : "";
}

export function InviteLinks({ path, invites, reload }: { path: string; invites: ListedInvite[]; reload: () => void }) {
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const [newest, ...older] = invites;

  // The confirmation that was open has closed, so focus goes to the result.
  useEffect(() => {
    if (notice) status.current?.focus();
  }, [notice]);

  function announce(text: string) {
    setNotice({ text });
    reload();
  }

  async function cancel(invite: ListedInvite): Promise<string | null> {
    const result = await requestJson("DELETE", `${path}/invites/${invite.id}`, undefined, "We couldn't turn off that link. Please try again.");
    if (!result.ok) return result.error;
    announce("That link is turned off.");
    return null;
  }

  const cancelButton = (invite: ListedInvite) => (
    <ConfirmAction
      label="Turn off link"
      accessibleLabel={`Turn off link that works until ${shortDate(invite.expires_at)}`}
      question="Turn off this link?"
      confirmLabel="Turn it off"
      busyLabel="Turning off…"
      onConfirm={() => cancel(invite)}
    >
      Anyone who still has it won&apos;t be able to join with it. People already in the group stay.
    </ConfirmAction>
  );

  return (
    <>
      <p ref={status} tabIndex={-1} role="status" className="m-0 mt-3 text-base font-medium text-juniper outline-none empty:hidden">
        {notice?.text}
      </p>
      {newest && (
        <section aria-label="Your newest link" className={`${CARD} mt-5 p-5`}>
          <ShareLink key={newest.id} url={newest.url} />
          <p className="m-0 mt-3 text-sm text-themed-muted [overflow-wrap:anywhere]">
            Works until {shortDate(newest.expires_at)}. Any adult with the link can join, so send it only to people you
            know.{madeBy(newest)}
          </p>
          <div className="mt-4 border-t border-divider pt-4">{cancelButton(newest)}</div>
        </section>
      )}
      <NewLink path={path} first={!newest} onMade={() => announce("Your new link is ready.")} />
      {older.length > 0 && (
        <section aria-labelledby="older-links" className="mt-7">
          <h2 id="older-links" className={`${SECTION_HEADING} px-1 pb-3`}>
            Other links that still work
          </h2>
          <ul className={`${CARD} m-0 list-none overflow-hidden p-0`}>
            {older.map((invite) => (
              <li key={invite.id} className="flex flex-col gap-3 border-t border-divider p-4 first:border-t-0">
                <div>
                  <p className="m-0 truncate text-sm text-themed-text">{invite.url}</p>
                  <p className="m-0 text-sm text-themed-muted [overflow-wrap:anywhere]">
                    Works until {shortDate(invite.expires_at)}.{madeBy(invite)}
                  </p>
                </div>
                <div>{cancelButton(invite)}</div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function NewLink({ path, first, onMade }: { path: string; first: boolean; onMade: () => void }) {
  const [days, setDays] = useState(INVITE_DEFAULT_DAYS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useId();

  async function make() {
    setBusy(true);
    setError("");
    const result = await postJson(`${path}/invites`, { expires_in_days: days }, "We couldn't make a link. Please try again.");
    setBusy(false);
    if (result.ok) onMade();
    else setError(result.error);
  }

  return (
    <div className={first ? `${CARD} mt-5 p-5` : "mt-5 px-1"}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-32">
          <label htmlFor={id} className="mb-1 block text-sm font-semibold text-themed-text">
            {first ? "How long the link works" : "Need another link? It works for"}
          </label>
          <select id={id} value={days} onChange={(e) => setDays(Number(e.target.value))} className={FIELD}>
            {INVITE_LIFETIMES_DAYS.map((d) => (
              <option key={d} value={d}>
                {LIFETIME_LABEL[d]}
              </option>
            ))}
          </select>
        </div>
        <Button onClick={make} disabled={busy} variant={first ? "primary" : "secondary"} className="flex-1 whitespace-nowrap sm:flex-none">
          {busy ? "Making it…" : first ? "Make an invite link" : "Make a new link"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-0 mt-2 text-sm font-medium text-error">
          {error}
        </p>
      )}
    </div>
  );
}

function LinkSkeleton() {
  return (
    <div className={`${CARD} fm-shimmer flex flex-col gap-3 p-5`}>
      <div className="h-12 rounded-[14px] bg-divider" />
      <div className="h-14 rounded-2xl bg-divider" />
    </div>
  );
}

function InviteSkeleton() {
  return (
    <div>
      <div className="mb-5 h-9 w-56 rounded-md bg-divider" />
      <LinkSkeleton />
    </div>
  );
}
