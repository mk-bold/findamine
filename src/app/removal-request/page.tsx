import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { ContactEmail, LegalSection } from "@/components/legal/legal-page";
import { OPERATOR_NAME, PRIVACY_PATH, SAFETY_PATH } from "@/lib/constants/legal";
import { HOME_REMOVAL_RADIUS_METERS, REMOVAL_RESPONSE_BUSINESS_DAYS } from "@/lib/safety/stop-reports";
import { RemovalRequestForm } from "./removal-request-form";

export const metadata: Metadata = {
  title: "Ask Us to Remove a Stop",
  description:
    "Own or manage a place that is a stop in a Findamine hunt? Ask us to remove it. We hide the stop from new players within 2 business days.",
  alternates: { canonical: "https://findamine.app/removal-request" },
};

const SECTIONS = [
  { id: "what-we-do", title: "What we do" },
  { id: "request", title: "Send a request" },
  { id: "next", title: "What happens next" },
  { id: "emergency", title: "In an emergency" },
] as const;

/**
 * Public removal request page (decision D19). No sign-in: the people who
 * need it (property owners, managers, neighbors, schools and cities) usually
 * have no account.
 */
export default function RemovalRequestPage() {
  const linkClass = "text-brand hover:underline";
  const dayCount: number = REMOVAL_RESPONSE_BUSINESS_DAYS;
  const days = dayCount === 1 ? "1 business day" : `${dayCount} business days`;
  return (
    <LegalPage
      title="Ask Us to Remove a Stop"
      sections={SECTIONS}
      intro={
        <p>
          {OPERATOR_NAME} hunts send players to real places. If a stop is on your property, too close to your home or
          causing trouble, tell us here. You don&apos;t need an account.
        </p>
      }
    >
      <LegalSection id="what-we-do" title="1. What we do">
        <ul>
          <li>
            We hide the stop from new players within <strong>{days}</strong> of your request while we look into it.
          </li>
          <li>
            If the stop is within <strong>{HOME_REMOVAL_RADIUS_METERS} meters</strong> (about{" "}
            {Math.round(HOME_REMOVAL_RADIUS_METERS * 3.28084)} feet) of a private home, we remove it whenever you ask.
          </li>
          <li>We ask the hunt&apos;s creator to move or delete the stop. We don&apos;t tell them who asked.</li>
        </ul>
      </LegalSection>

      <LegalSection id="request" title="2. Send a request">
        <p>
          The hunt link is the address of the hunt page, for example one that starts with findamine.app/browse/. If you
          don&apos;t have it, give the stop&apos;s name or the address of the place.
        </p>
        <RemovalRequestForm />
      </LegalSection>

      <LegalSection id="next" title="3. What happens next">
        <p>
          We reply by email. We use your name and email only to answer this request, and we don&apos;t share them with
          the hunt&apos;s creator or with players. Read more in our{" "}
          <Link href={PRIVACY_PATH} className={linkClass}>
            Privacy Policy
          </Link>
          .
        </p>
        <p>
          You can also email us at <ContactEmail />.
        </p>
      </LegalSection>

      <LegalSection id="emergency" title="4. In an emergency">
        <p>
          If someone is in danger right now, call <a href="tel:911" className={linkClass}>911</a>. This form isn&apos;t
          watched around the clock. Our tips for players are on{" "}
          <Link href={SAFETY_PATH} className={linkClass}>
            How to Play Safely
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
