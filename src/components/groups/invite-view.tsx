import { Eye, Users } from "lucide-react";
import AuthShell from "@/app/login/auth-shell";
import { ButtonLink } from "@/components/ui/button";
import { invitePath, type InvitePreview } from "@/lib/groups/invite-rules";
import { GROUP_SHARING_NOTICE, GROUP_SHARING_VERSION } from "@/lib/groups/sharing-notice";
import { JoinConfirm } from "./join-confirm";

type Group = NonNullable<InvitePreview["group"]>;

const TITLE = "Group invite";

/** Names are up to 60 characters and may be one long word. */
function GroupName({ name }: { name: string }) {
  return (
    <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-gray-900 [overflow-wrap:anywhere]">
      {name}
    </h2>
  );
}

function SharingNotice() {
  return (
    <section aria-labelledby="sharing-heading" className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm text-sky-900">
      <h3 id="sharing-heading" className="flex items-center gap-2 font-semibold">
        <Eye aria-hidden="true" className="h-4 w-4 shrink-0" />
        What the group sees
      </h3>
      <p className="mt-1">{GROUP_SHARING_NOTICE}</p>
    </section>
  );
}

/** A working invite: the preview to confirm, or the way in for a signed-out visitor. */
export function InviteView({
  code,
  group,
  invitedBy,
  signedIn,
}: {
  code: string;
  group: Group;
  invitedBy: string | null;
  signedIn: boolean;
}) {
  const next = encodeURIComponent(invitePath(code));

  if (!signedIn) {
    return (
      <AuthShell title={TITLE} subtitle="You've been invited to join">
        <div className="space-y-4">
          <div className="text-center">
            <GroupName name={group.name} />
            <p className="mt-1 text-sm text-gray-600">
              A group on Findamine, for adults 18 and older. Sign in or create an account to see more. You won&apos;t
              join until you say so.
            </p>
          </div>
          <SharingNotice />
          <div className="flex flex-col gap-3">
            <ButtonLink href={`/register?next=${next}`} block>
              Create an account
            </ButtonLink>
            <ButtonLink href={`/login?next=${next}`} variant="secondary" block>
              Sign in
            </ButtonLink>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={TITLE}>
      <JoinConfirm code={code} groupName={group.name} sharingVersion={GROUP_SHARING_VERSION}>
        <div className="text-center">
          <p className="text-sm text-gray-600 [overflow-wrap:anywhere]">
            {invitedBy ?? "Someone in this group"} invited you to join
          </p>
          <GroupName name={group.name} />
          <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-gray-600">
            <Users aria-hidden="true" className="h-4 w-4 shrink-0" />
            {`${group.member_count} ${group.member_count === 1 ? "member" : "members"}`}
          </p>
        </div>
        <SharingNotice />
      </JoinConfirm>
    </AuthShell>
  );
}

/** An invite that can't be used, with why and somewhere to go. */
export function InviteProblemView({
  title,
  message,
  groupName,
  homeHref,
}: {
  title: string;
  message: string;
  groupName?: string;
  homeHref: "/" | "/dashboard";
}) {
  return (
    <AuthShell title={title}>
      <div className="space-y-4 text-center">
        {groupName && <GroupName name={groupName} />}
        <p className="text-sm text-gray-600">{message}</p>
        <ButtonLink href={homeHref} variant="secondary" block>
          Go to Findamine
        </ButtonLink>
      </div>
    </AuthShell>
  );
}
