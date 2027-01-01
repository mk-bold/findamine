"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Tent } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { ButtonLink } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import type { GroupLoad } from "@/lib/groups/use-group-load";

export const GROUP_HEADING =
  "m-0 font-[family-name:var(--font-display)] text-[30px] font-semibold leading-[1.1] text-themed-text text-balance [overflow-wrap:anywhere]";
export const SECTION_HEADING = "m-0 font-[family-name:var(--font-display)] text-[22px] font-semibold text-themed-text";
export const CARD = "rounded-card border border-themed-border bg-surface";
export const FIELD =
  "min-h-12 w-full min-w-0 rounded-[14px] border border-themed-border bg-themed-bg px-3 py-2 text-base text-themed-text focus:border-brand focus:bg-surface focus:outline-none focus:ring-1 focus:ring-brand";

/** The frame every group screen sits in: same width as Profile and Home, with a way back. */
export function GroupScreen({ back, children }: { back: { href: string }; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-4 pt-4">
      <BackButton fallbackHref={back.href} />
      <div className="mt-4">{children}</div>
    </main>
  );
}

/** Not a failure, so no alert and no retry: a plain explanation and somewhere to go. */
function QuietNote({ title, message, action }: { title: string; message: string; action: { href: string; label: string } }) {
  return (
    <div className={`${CARD} flex flex-col items-start gap-4 p-5`}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-juniper-tint text-juniper" aria-hidden="true">
        <Tent className="h-6 w-6" />
      </span>
      <div className="flex flex-col gap-1">
        <h1 className="m-0 font-[family-name:var(--font-display)] text-2xl font-semibold leading-tight text-themed-text">{title}</h1>
        <p className="m-0 max-w-[60ch] text-base text-themed-muted">{message}</p>
      </div>
      <ButtonLink href={action.href} variant="secondary">
        {action.label}
      </ButtonLink>
    </div>
  );
}

/** Every state of a load except "ready". `skeleton` stands in for the finished screen. */
export function GroupLoadState({
  load,
  retry,
  what,
  skeleton,
}: {
  load: Exclude<GroupLoad<unknown>, { status: "ready" }>;
  retry: () => void;
  /** Completes "Loading ..." and "We couldn't load ...". */
  what: string;
  skeleton: ReactNode;
}) {
  const pathname = usePathname();
  switch (load.status) {
    case "loading":
      return (
        <div aria-busy="true">
          <p className="sr-only" role="status">
            Loading {what}
          </p>
          <div aria-hidden="true">{skeleton}</div>
        </div>
      );
    case "blocked":
      return (
        <QuietNote
          title="Groups aren't available right now"
          message={load.message}
          action={{ href: "/browse", label: "Explore hunts" }}
        />
      );
    case "missing":
      return (
        <QuietNote
          title="We couldn't find that group"
          message="It may have closed, or you're not a member of it anymore."
          action={{ href: "/groups", label: "Go to your groups" }}
        />
      );
    case "signed_out":
      return (
        <QuietNote
          title="Please sign in again"
          message="You've been signed out. Sign in and we'll bring you back here."
          action={{ href: `/login?next=${encodeURIComponent(pathname)}`, label: "Sign in" }}
        />
      );
    case "error":
      return <LoadError message={load.message ?? `We couldn't load ${what}. Please try again.`} onRetry={retry} className={`${CARD} p-5`} />;
  }
}
