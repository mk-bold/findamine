"use client";

/* eslint-disable @next/next/no-img-element -- short-lived signed URL from private storage */
import { useState } from "react";
import { UserRound } from "lucide-react";
import { initialsOf } from "@/components/home/home-data";
import { memberName, ROLE_LABEL } from "@/lib/groups/abilities";
import type { GroupMemberView } from "@/lib/groups/read";
import { cn } from "@/lib/utils/cn";

const TONES = ["bg-juniper-tint text-juniper", "bg-sky-tint text-link-dark", "bg-brand-light text-brand-dark"] as const;

function toneFor(id: string): string {
  return TONES[[...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TONES.length];
}

/** Photo, else initials, else a plain figure. Decorative: the name is always beside it, and gets the room when text is enlarged. */
export function MemberAvatar({
  member,
  className,
}: {
  member: Pick<GroupMemberView, "display_name" | "avatar_url"> & { user_id: string | null };
  className?: string;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const url = member.avatar_url !== broken ? member.avatar_url : null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-[44px] w-[44px] shrink-0 items-center justify-center overflow-hidden rounded-full text-[16px] font-bold",
        toneFor(member.user_id ?? ""),
        className
      )}
    >
      {url ? (
        <img src={url} alt="" width={44} height={44} loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(url)} />
      ) : member.display_name ? (
        initialsOf(member.display_name)
      ) : (
        <UserRound className="h-[20px] w-[20px]" />
      )}
    </span>
  );
}

/** One person: who they are, their role when it is more than member, and a line of `detail`. */
export function MemberIdentity({ member, detail }: { member: GroupMemberView; detail?: string | null }) {
  return (
    <>
      <MemberAvatar member={member} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="min-w-0 text-base font-semibold text-themed-text [overflow-wrap:anywhere]">{memberName(member)}</span>
          {member.is_you && <span className="rounded-full bg-brand-dark px-2 py-0.5 text-xs font-bold text-white">You</span>}
          {member.role !== "member" && (
            <span className="rounded-full bg-divider px-2 py-0.5 text-xs font-semibold text-themed-text">{ROLE_LABEL[member.role]}</span>
          )}
        </span>
        {detail && <span className="text-sm tabular-nums text-themed-muted">{detail}</span>}
      </span>
    </>
  );
}
