import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { ContactEmail, LegalSection } from "@/components/legal/legal-page";
import {
  CREATOR_GUIDELINES_PATH,
  OPERATOR_NAME,
  REMOVAL_REQUEST_PATH,
  TERMS_PATH,
  TERMS_SAFETY_ANCHOR,
} from "@/lib/constants/legal";

export const metadata: Metadata = {
  title: "How to Play Safely",
  description:
    "Tips for a safe Findamine hunt: before you go, on the way, at a stop, playing with kids, emergencies and reporting a stop.",
  alternates: { canonical: "https://findamine.app/safety" },
};

const SECTIONS = [
  { id: "before", title: "Before you go" },
  { id: "on-the-way", title: "On the way" },
  { id: "at-a-stop", title: "At a stop" },
  { id: "kids", title: "Playing with kids" },
  { id: "emergency", title: "In an emergency" },
  { id: "report", title: "How to report a stop" },
] as const;

/** When this page last changed. It changes on its own schedule, not with the terms. */
const PAGE_UPDATED = "2026-12-01";

/** Public "How to play safely" page (safety plan 8.5). No sign-in needed. */
export default function SafetyPage() {
  const linkClass = "text-brand hover:underline";
  return (
    <LegalPage
      lastUpdated={PAGE_UPDATED}
      title="How to Play Safely"
      sections={SECTIONS}
      intro={
        <>
          <p>
            {OPERATOR_NAME} sends you to real places. These tips help you get there and back safely.
            A hunt is never worth a risk. Skip any stop that doesn&apos;t feel safe.
          </p>
          <p>
            The rules for playing are in the{" "}
            <Link href={`${TERMS_PATH}${TERMS_SAFETY_ANCHOR}`} className={linkClass}>
              Terms of Use
            </Link>
            . This page is the longer advice.
          </p>
        </>
      }
    >
      <LegalSection id="before" title="1. Before you go">
        <ul>
          <li>Charge your phone. Bring a battery pack if the hunt is long.</li>
          <li>Tell someone where you&apos;re going and when you&apos;ll be back.</li>
          <li>
            Check the weather and the time of sunset. If the hunt says &quot;Daylight only&quot;,
            finish before dark.
          </li>
          <li>Wear shoes you can walk in, and dress for the weather.</li>
          <li>Bring water. Bring sunscreen on sunny days.</li>
          <li>
            Read the hunt&apos;s safety notes before you start. Stops near traffic, water or rough
            ground say so.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="on-the-way" title="2. On the way">
        <ul>
          <li>Stop walking when you look at your screen. Look up when you move.</li>
          <li>Stay on sidewalks, paths and open public ground. Cross streets at crosswalks.</li>
          <li>
            Never play while driving, cycling or riding a scooter. In a car, only a passenger should
            play.
          </li>
          <li>
            Don&apos;t climb fences or walls. Don&apos;t go into water, onto roads, rail lines or
            rooftops, or onto private property. That holds even if a clue seems to point there.
          </li>
          <li>Keep one ear free so you can hear traffic.</li>
          <li>If it gets dark or the weather turns bad, stop and finish another day.</li>
        </ul>
      </LegalSection>

      <LegalSection id="at-a-stop" title="3. At a stop">
        <ul>
          <li>
            You only need to get near a stop. Never climb or go past a barrier to get closer.
          </li>
          <li>Don&apos;t block doors, driveways, sidewalks or traffic. Groups should step aside.</li>
          <li>Don&apos;t touch or feed animals. Don&apos;t eat or drink anything you find.</li>
          <li>Take photos of places and things, not of people who didn&apos;t agree to it.</li>
          <li>Follow posted signs and opening hours, and do what staff or owners ask.</li>
          <li>If a stop looks unsafe, closed or private, skip it.</li>
        </ul>
      </LegalSection>

      <LegalSection id="kids" title="4. Playing with kids">
        <ul>
          <li>
            Children should play with a parent, teacher or other responsible adult the whole time.
          </li>
          <li>The adult reads the safety notes and decides which stops to skip.</li>
          <li>Keep kids on paths, and hold hands near traffic and water.</li>
          <li>Pick hunts made for their age, with short distances.</li>
          <li>Teachers: follow your school&apos;s rules for off-campus activities and supervision.</li>
        </ul>
      </LegalSection>

      <LegalSection id="emergency" title="5. In an emergency">
        <ul>
          <li>
            <strong>Call 911</strong>, or your local emergency number if you are outside the United
            States.
          </li>
          <li>{OPERATOR_NAME} doesn&apos;t watch where you are, and it can&apos;t send help.</li>
          <li>
            If you get lost, stop where you are. Use your phone&apos;s map to head back the way you
            came, or to a busy public place.
          </li>
          <li>If someone makes you feel unsafe, leave and go where other people are.</li>
        </ul>
      </LegalSection>

      <LegalSection id="report" title="6. How to report a stop">
        <p>
          To report a stop that is unsafe, on private property, or closed, use Report on the stop
          and choose the reason that fits. Reports of unsafe places go to an administrator straight
          away.
        </p>
        <p>
          If you own or manage a place and want a stop moved, use the{" "}
          <Link href={REMOVAL_REQUEST_PATH} className={linkClass}>
            request to move a stop
          </Link>
          . You can also email <ContactEmail />.
        </p>
        <p>
          Making your own hunt? Read the{" "}
          <Link href={CREATOR_GUIDELINES_PATH} className={linkClass}>
            creator guidelines
          </Link>{" "}
          to pick safe stops.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
