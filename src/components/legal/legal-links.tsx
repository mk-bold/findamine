import { Fragment } from "react";
import Link from "next/link";
import {
  CREATOR_GUIDELINES_PATH,
  PRIVACY_PATH,
  REMOVAL_REQUEST_PATH,
  SAFETY_PATH,
  TERMS_PATH,
} from "@/lib/constants/legal";
import { cn } from "@/lib/utils/cn";
import { FEEDBACK_PATH } from "@/lib/feedback/app-feedback";

const LINK_CLASS = "inline-flex min-h-8 items-center hover:text-gray-700 hover:underline";

const LINKS = [
  { href: PRIVACY_PATH, label: "Privacy Policy" },
  { href: TERMS_PATH, label: "Terms of Use" },
  { href: SAFETY_PATH, label: "How to play safely" },
  { href: CREATOR_GUIDELINES_PATH, label: "Creator guidelines" },
  { href: REMOVAL_REQUEST_PATH, label: "Ask to move a stop" },
  { href: "/research", label: "Research" },
  { href: `${FEEDBACK_PATH}?type=idea`, label: "Suggest a feature" },
  { href: FEEDBACK_PATH, label: "Send feedback" },
] as const;

/**
 * Legal and safety footer for the signed-out screens (launch, sign in, sign
 * up, password reset, not found): privacy, terms, safety tips, creator
 * guidelines, the property-owner request form and the feedback form. Each link is at least 32px
 * tall so it is an easy tap target without making the text bigger. The row
 * wraps, centered, on narrow screens.
 */
export default function LegalLinks({ className }: { className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center justify-center text-xs text-gray-500", className)}>
      {LINKS.map((link, i) => (
        <Fragment key={link.href}>
          {i > 0 && (
            <span aria-hidden="true" className="mx-2">
              &middot;
            </span>
          )}
          <Link href={link.href} className={LINK_CLASS}>
            {link.label}
          </Link>
        </Fragment>
      ))}
    </p>
  );
}
