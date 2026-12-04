"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { feedbackHref, type FeedbackType } from "@/lib/feedback/app-feedback";
import { cn } from "@/lib/utils/cn";

/**
 * "Report a problem": opens the feedback form set to "Something's broken",
 * with the current page attached. Used on error screens and failed loads.
 * (The global error boundary has its own plain <a>: the router may be what
 * failed there.)
 */
export function ReportProblemLink({
  className,
  label = "Report a problem",
  type = "broken",
}: {
  className?: string;
  label?: string;
  type?: FeedbackType;
}) {
  const pathname = usePathname();
  const href = feedbackHref({ type, from: pathname });
  const classes = cn("inline-flex min-h-11 items-center text-sm font-semibold text-brand hover:underline", className);
  return (
    <Link href={href} className={classes}>
      {label}
    </Link>
  );
}
