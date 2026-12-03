"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";

interface NextHunt {
  id: string;
  title: string;
}

/**
 * "Next: play The Getaway" on the summary screen after a first hunt
 * (lib/hunts/second-hunt). The server decides whether to suggest it
 * (GET /api/v1/play/next-hunt); nothing shows while it answers or if it fails.
 */
export function NextHuntLink({ huntId }: { huntId: string }) {
  const [next, setNext] = useState<NextHunt | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/play/next-hunt?after=${encodeURIComponent(huntId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { next?: NextHunt | null } | null) => {
        if (!cancelled && body?.next?.id) setNext(body.next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [huntId]);

  if (!next) return null;
  return <NextHuntButton next={next} />;
}

/** The button itself. Exported for tests. */
export function NextHuntButton({ next }: { next: NextHunt }) {
  return (
    <div className="mb-3 w-full">
      <ButtonLink href={`/browse/${next.id}`} variant="light" size="xl" block>
        Next: play {next.title}
        <ArrowRight className="h-5 w-5" aria-hidden="true" />
      </ButtonLink>
      <p className="mt-2 text-center text-base text-[#D6EFE0]">It&apos;s your second hunt. You can play it today.</p>
    </div>
  );
}
