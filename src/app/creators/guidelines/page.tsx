import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { ContactEmail, LegalSection } from "@/components/legal/legal-page";
import {
  OPERATOR_NAME,
  REMOVAL_REQUEST_PATH,
  SAFETY_PATH,
  TERMS_CREATOR_ANCHOR,
  TERMS_CREATOR_SECTION_TITLE,
  TERMS_PATH,
} from "@/lib/constants/legal";
import { HAZARD_LABELS } from "@/lib/safety/hazards";

export const metadata: Metadata = {
  title: "Creator Guidelines",
  description:
    "How to choose safe stops and write safe challenges for a Findamine hunt, written for teachers planning a class hunt.",
  alternates: { canonical: "https://findamine.app/creators/guidelines" },
};

const SECTIONS = [
  { id: "your-job", title: "Your job as a creator" },
  { id: "good-places", title: "Good places for stops" },
  { id: "avoid", title: "Places to avoid" },
  { id: "getting-there", title: "Getting there" },
  { id: "challenges", title: "Challenges" },
  { id: "time-weather", title: "Time of day and weather" },
  { id: "safety-notes", title: "Safety notes" },
  { id: "kids-teens", title: "Kids and teens" },
  { id: "findbot", title: "FindBot" },
  { id: "test-it", title: "Test it" },
  { id: "keep-current", title: "Keep it current" },
  { id: "grades", title: "Hunts used for a grade" },
  { id: "move-a-stop", title: "If someone asks you to move a stop" },
] as const;

/** When this page last changed. It changes on its own schedule, not with the terms. */
const PAGE_UPDATED = "2026-12-01";

/** Public creator guidelines (safety plan 7.2 and decision D18). No sign-in needed. */
export default function CreatorGuidelinesPage() {
  const linkClass = "text-brand hover:underline";
  return (
    <LegalPage
      lastUpdated={PAGE_UPDATED}
      title="Creator Guidelines"
      sections={SECTIONS}
      intro={
        <>
          <p>
            This page is for anyone building a hunt, most often a teacher planning a class hunt. It
            explains how to choose stops and write challenges that are safe to play.
          </p>
          <p>
            The rules you agree to are in the{" "}
            <Link href={`${TERMS_PATH}${TERMS_CREATOR_ANCHOR}`} className={linkClass}>
              Terms of Use, section &quot;{TERMS_CREATOR_SECTION_TITLE}&quot;
            </Link>
            . When you submit a hunt, a checklist asks you to confirm the points below.
          </p>
        </>
      }
    >
      <LegalSection id="your-job" title="1. Your job as a creator">
        <p>
          You choose where people walk. Players, including children and teens, will trust that your
          stops are safe to reach. {OPERATOR_NAME} reviewers read your hunt and look at your map
          pins, but they do not visit your stops.
        </p>
      </LegalSection>

      <LegalSection id="good-places" title="2. Good places for stops">
        <ul>
          <li>Public parks with paths.</li>
          <li>Campus quads and walkways.</li>
          <li>Public plazas.</li>
          <li>The outside of libraries and museums.</li>
          <li>Monuments and public art with sidewalk access.</li>
        </ul>
        <p>Look for places with people around and good lighting.</p>
      </LegalSection>

      <LegalSection id="avoid" title="3. Places to avoid">
        <ul>
          <li>Private homes and yards.</li>
          <li>
            Businesses, churches and private campuses, unless the owner or manager says yes. Tick
            &quot;{HAZARD_LABELS.permission_obtained}&quot; on the stop when they do.
          </li>
          <li>
            K-12 schools and daycares, unless it is your own class&apos;s hunt and the school
            approved it.
          </li>
          <li>Construction sites, rooftops, rail lines, highways and road medians.</li>
          <li>
            Water edges, cliffs, steep or unstable ground, caves, mines, abandoned buildings and
            drainage channels.
          </li>
          <li>Military, police, government security and utility sites.</li>
          <li>Hospital and emergency-service entrances.</li>
          <li>Places that are closed or locked at the times your hunt runs.</li>
          <li>Spots where a group of players would block a door, a driveway, a sidewalk or traffic.</li>
        </ul>
      </LegalSection>

      <LegalSection id="getting-there" title="4. Getting there">
        <p>
          Every stop should be reachable on a sidewalk, path or open public ground, using
          crosswalks. No fences, no climbing, and no shortcuts across roads or private land.
        </p>
      </LegalSection>

      <LegalSection id="challenges" title="5. Challenges">
        <p>
          Never ask players to climb, enter water, run, touch animals, eat or drink anything, go
          inside a building that is not open to the public, photograph strangers, or do anything
          illegal.
        </p>
        <p>
          Do not hide or leave physical objects, boxes or containers at any stop. All Findamine
          stops use things already at the place.
        </p>
        <p>Photo challenges should be of places and objects, not of people who did not agree to it.</p>
      </LegalSection>

      <LegalSection id="time-weather" title="6. Time of day and weather">
        <ul>
          <li>
            Turn on &quot;Daylight only&quot; in Hunt Settings if any stop is unlit or hard to reach
            in the dark. A stop marked &quot;{HAZARD_LABELS.unlit_at_night}&quot; makes the hunt
            daylight only by itself.
          </li>
          <li>Think about ice, heat and storms.</li>
          <li>Set the hunt&apos;s schedule so it does not run at night, unless every stop is safe at night.</li>
        </ul>
      </LegalSection>

      <LegalSection id="safety-notes" title="7. Safety notes">
        <p>
          Add a note to any stop near traffic, water, drop-offs, wildlife or uneven ground, or with
          limited hours. Players see the note while walking to that stop.
        </p>
        <p>
          In the stop editor, tick the flags that fit: {HAZARD_LABELS.near_traffic},{" "}
          {HAZARD_LABELS.near_water}, {HAZARD_LABELS.steep_or_uneven}, {HAZARD_LABELS.unlit_at_night}{" "}
          or {HAZARD_LABELS.limited_hours}. A stop with any of these flags needs a note before you can
          save it.
        </p>
      </LegalSection>

      <LegalSection id="kids-teens" title="8. Kids and teens">
        <ul>
          <li>Hunts for children assume an adult is with them.</li>
          <li>Keep distances short and routes off busy roads.</li>
          <li>For class hunts, follow your school&apos;s rules for off-campus activities and supervision.</li>
        </ul>
      </LegalSection>

      <LegalSection id="findbot" title="9. FindBot">
        <p>
          FindBot ({OPERATOR_NAME}&apos;s AI helper) writes clues and challenges from text. It has
          never seen your stops, and it can be wrong about places. Read and fix everything it writes.
        </p>
      </LegalSection>

      <LegalSection id="test-it" title="10. Test it">
        <p>Walk the route yourself before you publish, and again if a stop changes.</p>
      </LegalSection>

      <LegalSection id="keep-current" title="11. Keep it current">
        <p>
          If you learn a stop is unsafe or closed, edit or unpublish the hunt. If a property owner
          asks you to move a stop, move it.
        </p>
      </LegalSection>

      <LegalSection id="grades" title="12. Hunts used for a grade">
        <p>
          If you use a hunt for a grade, offer another way to complete the activity. Some students
          can&apos;t walk the route, or shouldn&apos;t, because of a disability, an injury, the
          weather, their family&apos;s rules or how safe they feel. An alternative might be a
          version on your own campus, a virtual walk through the stops, or a short written task on
          the same topic.
        </p>
      </LegalSection>

      <LegalSection id="move-a-stop" title="13. If someone asks you to move a stop">
        <p>
          Property owners can ask us to move a stop through the{" "}
          <Link href={REMOVAL_REQUEST_PATH} className={linkClass}>
            request to move a stop
          </Link>{" "}
          form. We hide the stop from new players while we look into it. If an owner asks you
          directly, move the stop, then let us know at <ContactEmail />.
        </p>
        <p>
          For the player side of safety, see{" "}
          <Link href={SAFETY_PATH} className={linkClass}>
            How to play safely
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
