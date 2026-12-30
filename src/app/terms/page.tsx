import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { ContactEmail, LegalSection } from "@/components/legal/legal-page";
import {
  COMPLIANCE_PATH,
  CONTACT_PHONE,
  CREATOR_GUIDELINES_PATH,
  GOVERNING_STATE,
  MAILING_ADDRESS,
  OPERATOR_LEGAL_FORM,
  OPERATOR_LEGAL_NAME,
  OPERATOR_NAME,
  PRIVACY_PATH,
  REMOVAL_REQUEST_PATH,
  TERMS_CREATOR_ANCHOR,
  TERMS_CREATOR_SECTION_TITLE,
  TERMS_SAFETY_ANCHOR,
  TERMS_SAFETY_SECTION_TITLE,
} from "@/lib/constants/legal";

export const metadata: Metadata = {
  title: "Terms of Use",
  description: "The rules for playing Findamine, posting content, and staying safe outdoors.",
  alternates: { canonical: "https://findamine.app/terms" },
};

/**
 * Plan: docs/SAFETY_LIABILITY_PLAN.md, section 5.3, and decisions D1 and D5
 * to D8. On 2026-12-03 the owner decided to ship this text as our best effort
 * without an attorney review (D20 changed). Every statement about what the
 * app does was checked against the code. If a feature changes, change this
 * page and LAST_UPDATED in lib/constants/legal.ts together.
 *
 * The research section is tied to the IRB-approved consent. Its wording must
 * not change. Only its number may.
 */

const RISK_ID = TERMS_SAFETY_ANCHOR.slice(1);
const CREATOR_ID = TERMS_CREATOR_ANCHOR.slice(1);

const SECTIONS: ReadonlyArray<{ id: string; title: string }> = [
  { id: "agreement", title: "Agreeing to these terms" },
  { id: "accounts", title: "Accounts and age" },
  { id: "parents", title: "Parents, guardians and teachers" },
  { id: RISK_ID, title: TERMS_SAFETY_SECTION_TITLE },
  { id: "safety", title: "Play safely and lawfully" },
  { id: CREATOR_ID, title: TERMS_CREATOR_SECTION_TITLE },
  { id: "conduct", title: "Community rules" },
  { id: "content", title: "Your content" },
  { id: "moderation", title: "Reporting, moderation and removal requests" },
  { id: "findbot", title: "FindBot and other automated tools" },
  { id: "research", title: "Research participation" },
  { id: "ending", title: "Ending your account" },
  { id: "disclaimers", title: "Disclaimers" },
  { id: "release", title: "Release (adults only)" },
  { id: "indemnity", title: "Indemnity (adults only)" },
  { id: "liability", title: "Limitation of liability" },
  { id: "disputes", title: "Disputes, governing law and courts" },
  { id: "changes", title: "Changes to these terms" },
  { id: "general", title: "General terms" },
  { id: "contact", title: "Contact us" },
];

/** "4. Your safety and the risks you accept": the heading follows the order above. */
function numbered(id: string): string {
  const index = SECTIONS.findIndex((s) => s.id === id);
  if (index < 0) throw new Error(`Unknown terms section: ${id}`);
  return `${index + 1}. ${SECTIONS[index].title}`;
}

/**
 * A boxed, bold block for the clauses that limit a user's rights (accepting
 * the risks, the release, the indemnity and the cap), so they are never in
 * small print.
 */
function Conspicuous({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 font-semibold text-gray-900 space-y-2">
      {children}
    </div>
  );
}

export default function TermsOfUsePage() {
  const linkClass = "text-brand hover:underline";
  return (
    <LegalPage
      title="Terms of Use"
      sections={SECTIONS}
      intro={
        <p>
          These terms are the rules for using {OPERATOR_NAME}, a free location-based game where you
          follow clues to real places and complete challenges. We have tried to keep them in plain
          language.
        </p>
      }
    >
      <LegalSection id="agreement" title={numbered("agreement")}>
        <p>These terms are an agreement between you and {OPERATOR_LEGAL_NAME}, {OPERATOR_LEGAL_FORM}{" "}
          (&quot;{OPERATOR_NAME}&quot;, &quot;we&quot;, &quot;us&quot;). You accept them by ticking
          the box when you create your account, and again when we ask you to accept a new version.
          Each time you start a hunt, the app reminds you of the safety rules and asks you to confirm
          that you accept these terms for that hunt.</p>
        <p><strong>Please read section 4 (<a href={TERMS_SAFETY_ANCHOR} className={linkClass}>
          {TERMS_SAFETY_SECTION_TITLE}</a>) and <a href="#release" className={linkClass}>sections
          14 to 17</a> carefully, because they limit what you can claim from us if something goes
          wrong.</strong>{" "}If you are under 18, read these terms with a parent or guardian. If you do
          not agree, do not use {OPERATOR_NAME}.</p>
        <p>Our <Link href={PRIVACY_PATH} className={linkClass}>Privacy Policy</Link>{" "}explains how
          we handle your information.</p>
      </LegalSection>

      <LegalSection id="accounts" title={numbered("accounts")}>
        <ul>
          <li>You must be at least 13 to create your own account. Teens (13 to 17) should have a
            parent or guardian&apos;s permission.</li>
          <li>Accounts for children under 13 can be created only by a parent or teacher, and stay
            inactive until that adult gives consent. The adult is responsible for supervising the
            child&apos;s use of the app.</li>
          <li>Parent, teacher and hunt-creator accounts are for adults (18 or older).</li>
          <li>Give accurate information when you sign up, keep your password private, and tell us
            if you think someone else is using your account. You are responsible for what happens
            under your account.</li>
          <li>One person per account. Do not impersonate anyone.</li>
          <li>The person who signs up must be the person who will use the account. A teacher,
            organizer or friend cannot accept these terms for someone else who has their own
            account.</li>
        </ul>
      </LegalSection>

      <LegalSection id="parents" title={numbered("parents")}>
        <ul>
          <li>If you create a child account, consent to one, or allow a teen in your care to use
            {" "}{OPERATOR_NAME}, you agree to these terms for yourself, and you agree to supervise the
            child&apos;s play or make sure another responsible adult does.</li>
          <li>You will choose hunts that suit the child&apos;s age, the place, the weather and the
            time of day, and you will stop a hunt if a place is not safe.</li>
          <li>A teacher who creates child accounts or runs a hunt for a class confirms that the
            school has authorized it, and that the hunt follows the school&apos;s rules for
            supervision, field trips and off-campus activities.</li>
          <li>Nothing in these terms asks a parent or guardian to give up a child&apos;s own legal
            rights.</li>
        </ul>
      </LegalSection>

      <LegalSection id={RISK_ID} title={numbered(RISK_ID)}>
        <p>{OPERATOR_NAME} sends you to real places. Moving around in the real world has risks that
          no app can remove. They include:</p>
        <ul>
          <li>traffic, bikes, scooters and parked cars,</li>
          <li>uneven ground, curbs, stairs, slopes, ice and mud,</li>
          <li>water, cliffs, ledges, roofs and other heights,</li>
          <li>construction sites, railways and other work areas,</li>
          <li>heat, cold, sun, storms and darkness,</li>
          <li>animals, plants and insects,</li>
          <li>going alone, getting lost or tired, or getting separated from your group,</li>
          <li>other people in public places, and</li>
          <li>places that have changed since the hunt was made, such as construction, closures, new
            fences or new owners.</li>
        </ul>
        <p><strong>These risks can cause injury, illness, property damage and, rarely,
          death.</strong></p>
        <ul>
          <li><strong>A hunt is not a promise.</strong>{" "}A stop in a hunt does not mean the place
            is safe, open, legal to enter, or the same as when the hunt was made. A pin on the map
            is not permission to go there.</li>
          <li><strong>We don&apos;t control the places.</strong>{" "}Neither {OPERATOR_NAME} nor the
            hunt&apos;s creator owns, inspects or controls the places in a hunt, or the people
            there. {OPERATOR_NAME} reviewers read hunts and look at their map pins. They do not
            visit stops.</li>
          <li><strong>You decide.</strong>{" "}You choose whether, when and how to go to each stop.
            You can skip any stop at any time. Skip one that looks unsafe, private or closed, and
            report it.</li>
          <li><strong>Not an emergency service.</strong>{" "}{OPERATOR_NAME} cannot call for help,
            track you for a rescue, or tell anyone where you are. In an emergency, call 911 or your
            local emergency number.</li>
        </ul>
        <Conspicuous>
          <p>If you are 18 or older, you voluntarily accept the risks described in this section, to
            the fullest extent the law allows. This does not cover harm caused by our gross
            negligence or intentional misconduct.</p>
        </Conspicuous>
      </LegalSection>

      <LegalSection id="safety" title={numbered("safety")}>
        <p>{OPERATOR_NAME} sends you to real places. Your safety is your responsibility, and
          a hunt is never a reason to take a risk.</p>
        <ul>
          <li><strong>Stay aware of your surroundings.</strong>{" "}Do not look at your screen while
            walking near traffic, crossing streets, cycling, or driving.</li>
          <li>Never use the app while driving, biking, scooting or skating. If the app asks whether
            you are a passenger, answer truthfully.</li>
          <li>Don&apos;t run or hurry for points. Travel between stops is never timed.</li>
          <li><strong>Do not trespass.</strong>{" "}Stay on public land or places you have permission
            to be. Do not enter private property, closed areas, or restricted buildings, even if a
            clue seems to point there.</li>
          <li><strong>Obey all laws</strong>, posted signs, park rules, and instructions from
            property owners, staff and police.</li>
          <li>Follow park hours, curfews and posted closures.</li>
          <li><strong>Avoid danger.</strong>{" "}Skip any stop that is unsafe, for example because of
            weather, darkness, water, cliffs, construction or traffic. Never climb fences, walls,
            trees or roofs, and never go into water, for a stop.</li>
          <li>Play with a friend when you can, and tell someone where you are going, especially
            at night.</li>
          <li><strong>Children</strong>{" "}should play with a parent, teacher or other responsible
            adult.</li>
          <li>In a team, each player is responsible for their own safety. Don&apos;t pressure a
            teammate into a stop they don&apos;t want to do.</li>
          <li>If a hunt is part of a class and a stop or the route is not safe for you, tell your
            teacher. Teachers should offer another way to complete the activity (see the{" "}
            <Link href={CREATOR_GUIDELINES_PATH} className={linkClass}>Creator Guidelines</Link>).</li>
          <li>Hunt creators must place stops only in places that are public, safe and legal to
            visit (see <a href={TERMS_CREATOR_ANCHOR} className={linkClass}>section 6</a>).</li>
        </ul>
      </LegalSection>

      <LegalSection id={CREATOR_ID} title={numbered(CREATOR_ID)}>
        <p>If you create a hunt, you decide where other people will go, often people you have never
          met, including teens and children. You agree that:</p>
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>Every stop is in a place open to the public at the times your hunt runs, or you have
            the permission of the owner or manager, and you will show us that permission if we
            ask.</li>
          <li>You have been to every stop, or know each place first-hand, and you checked it
            recently.</li>
          <li>No stop or challenge asks players to do anything the Creator Guidelines prohibit,
            including climbing, entering water, crossing roads away from crosswalks, entering
            private, closed or restricted areas, hiding or leaving physical objects or containers at
            a stop, or breaking any law or rule.</li>
          <li>You will add safety notes and hazard flags where the guidelines call for them, and
            mark the hunt &quot;daylight only&quot; when any stop is unsafe in the dark.</li>
          <li>You will read and correct everything FindBot or any other tool wrote for your hunt.
            You are responsible for it as if you wrote it yourself.</li>
          <li>You will fix or unpublish your hunt promptly if you learn a stop has become unsafe,
            closed or unwelcome, or if a property owner asks you to move it.</li>
          <li>Our review does not make {OPERATOR_NAME} responsible for your hunt. Reviewers screen
            hunt text and map pins for obvious problems. They do not visit stops, and approval is
            not a finding that a stop is safe or legal.</li>
          <li>If you are 18 or older, the indemnity in{" "}
            <a href="#indemnity" className={linkClass}>section 15</a>{" "}applies to claims that
            arise from your breaking these rules.</li>
        </ol>
        <p>The <Link href={CREATOR_GUIDELINES_PATH} className={linkClass}>Creator Guidelines</Link>{" "}
          explain these rules in more detail and are part of these terms.</p>
        <p><strong>How review works.</strong>{" "}Before you submit a hunt for review, you tick each
          item on the publish safety checklist. We record what you confirmed, and when. The hunt
          then goes into a review queue. It appears in the public hunt catalogue only after a
          {" "}{OPERATOR_NAME} reviewer approves it. Until then you, reviewers, and students on your
          class rosters can still play it. A reviewer may reject a hunt and tell you why. A rejected
          hunt can only be opened by you and reviewers until you fix it and submit it again. If you
          change an approved hunt (for example its title, description, clues, hints, challenges,
          places, safety notes or hazard flags), it leaves the catalogue and goes back for
          review.</p>
      </LegalSection>

      <LegalSection id="conduct" title={numbered("conduct")}>
        <p><strong>We have zero tolerance for objectionable content and abusive users.</strong>{" "}You
          may not post, send or create anything that:</p>
        <ul>
          <li>harasses, bullies, threatens, stalks or intimidates anyone;</li>
          <li>is hateful or discriminatory, or attacks people for who they are;</li>
          <li>is sexual, sexually suggestive, pornographic, or exploits or endangers children in
            any way;</li>
          <li>is violent or graphic, or encourages self-harm, dangerous acts or illegal
            activity;</li>
          <li>shares someone else&apos;s personal information, such as their address, phone number,
            school or location, or photos of people without their permission;</li>
          <li>is spam, a scam, advertising, or malware; or</li>
          <li>infringes someone else&apos;s copyright, trademark or other rights.</li>
        </ul>
        <p>Also do not cheat by faking your location, use bots or scripts, try to get into other
          people&apos;s accounts, or interfere with the app or its security.</p>
        <p>To help enforce these rules, the app automatically checks the text you enter (chat
          messages, kudos, shoutouts, wall posts, hunt reviews, display names, team names and hunt
          text) and refuses text that contains objectionable words. The check is stricter on
          children&apos;s accounts. It will not catch everything, so the rules above still apply to
          anything it lets through.</p>
      </LegalSection>

      <LegalSection id="content" title={numbered("content")}>
        <p>You own what you create and post, such as messages, photos, reviews and hunts. By
          posting it you give {OPERATOR_NAME} permission to store, display and share it within the
          app, to the people you post it to, so the game can work. For hunts you publish, that
          includes showing them in the public hunt catalogue. This permission ends when you delete
          the content, except for copies other people have already received or that we must keep
          for legal or safety reasons (such as a copy of reported content). Deleting your account
          deletes your personal posts, but hunts and other content you made for other people stay
          in the app, shown as by &quot;Deleted user&quot;, unless you delete them first. See section
          8 of the <Link href={PRIVACY_PATH} className={linkClass}>Privacy Policy</Link>.</p>
        <p>Only post content you have the right to share.</p>
        <p>Hunts you publish go to a review queue before they are listed in the public catalogue.{" "}
          <a href={TERMS_CREATOR_ANCHOR} className={linkClass}>Section 6</a>{" "}explains the rules
          for creators and what review does and does not mean.</p>
      </LegalSection>

      <LegalSection id="moderation" title={numbered("moderation")}>
        <ul>
          <li>If you see content or behavior that breaks these rules, report it with the Report
            option in the app, which is available on chat messages, kudos, player profiles and
            hunt stops, or email us at <ContactEmail />. A report keeps a copy of the reported
            text where it can, so it can be reviewed even if the original is changed or
            deleted.</li>
          <li>To report a stop that is unsafe, on private property, or closed, tap{" "}
            <strong>Report unsafe spot</strong>{" "}on the stop and choose the reason that fits. To
            skip the stop as well, choose <strong>This stop isn&apos;t safe or I can&apos;t get
            in</strong>{" "}in the More menu. Reports of unsafe places go to an administrator
            straight away. When two different players report a stop as unsafe or private, we hide
            it from players until we have looked at it.</li>
          <li>You can <strong>block</strong>{" "}any player from their profile and manage your blocks
            in <strong>Settings → Blocked players</strong>. Blocking works both ways: neither of
            you sees the other&apos;s chat messages, kudos, wall posts or shoutouts, neither can
            send the other kudos, shoutouts or friend requests, and any friendship between you is
            removed. The other player is not told.</li>
          <li>Kudos can only be sent to people you are connected with: friends, teammates,
            classmates, or a recruiter and the player they invited.</li>
          <li>Reports are reviewed by Findamine administrators, normally within 24 hours. We may
            remove content and warn, suspend or permanently ban the user who posted it. Removed
            content is hidden from everyone.</li>
          <li>We may also remove content or restrict accounts on our own initiative, including
            when our automated systems detect spam or abuse.</li>
          <li>If you believe your content was removed by mistake, contact us.</li>
          <li><strong>Property owners and managers.</strong>{" "}If a stop is on or next to your
            property, or sends players to your door or driveway, use our{" "}
            <Link href={REMOVAL_REQUEST_PATH} className={linkClass}>removal request form</Link>{" "}
            or email us at <ContactEmail /> with the address. We hide the stop from new players
            while we look into it, normally within 2 business days, and we remove any stop on or
            within 40 meters of a private home on request.</li>
          <li><strong>Copyright and DMCA notices.</strong>{" "}If you believe content on{" "}
            {OPERATOR_NAME} infringes your copyright under the Digital Millennium Copyright Act
            (17 U.S.C. § 512), send a written notice to {OPERATOR_LEGAL_NAME}&apos;s Designated
            Copyright Agent at <ContactEmail />, {MAILING_ADDRESS}, or {CONTACT_PHONE}, identifying
            the copyrighted work, the allegedly infringing material, your contact details, and a
            good-faith statement under penalty of perjury. We terminate repeat infringers where
            appropriate.</li>
        </ul>
      </LegalSection>

      <LegalSection id="findbot" title={numbered("findbot")}>
        <p>FindBot is an AI helper that suggests clues, challenges and hunt text. It works only from
          the text you give it. It has never seen your stops, and it can be wrong about places,
          distances, opening hours and safety. Treat what it writes as a draft. Whoever publishes a
          hunt is responsible for every word in it.</p>
        <p><strong>AI disclaimers.</strong>{" "}AI-generated suggestions and optional adult AI photo
          checks are provided &quot;as is&quot; without warranty of accuracy, legality or safety.
          Do not rely on AI output as safety, legal or professional advice. {OPERATOR_LEGAL_NAME}{" "}
          does not use user or student content to train third-party or internal AI models.</p>
      </LegalSection>

      {/* IRB-approved wording: do not edit the paragraph below. Only the number may change. */}
      <LegalSection id="research" title={numbered("research")}>
        <p>{OPERATOR_NAME} is being used in a student honors research project at Brigham Young
          University. Taking part is completely voluntary, is open only to adults (18 or older),
          and requires your separate consent in the app. If your account has no date of birth, the
          consent screen asks for it before you can join; it is used only to confirm that you are
          18 or older. Saying no will not affect your grade,
          your standing in any class, or how you can use {OPERATOR_NAME}, and you can withdraw at
          any time. See section 5 of the <Link href={PRIVACY_PATH} className={linkClass}>Privacy
          Policy</Link> for details.</p>
      </LegalSection>

      <LegalSection id="ending" title={numbered("ending")}>
        <p>You can stop using {OPERATOR_NAME} at any time and delete your account in the app from{" "}
          <strong>Settings → Delete account</strong>. Deletion cannot be undone. If you are a
          parent, deleting your account also deletes the child and teen accounts you created.
          Section 8 of the <Link href={PRIVACY_PATH} className={linkClass}>Privacy Policy</Link>{" "}
          explains what is deleted and the few records that are kept. Some safety and agreement
          records are kept after you delete your account, as that section explains. We may suspend
          or close accounts that break these terms, put other people at risk, or that we are
          required to close by law.</p>
      </LegalSection>

      <LegalSection id="disclaimers" title={numbered("disclaimers")}>
        <p>{OPERATOR_NAME} is provided free and &quot;as is&quot;. We do our best, but we do not
          promise that the app will always work, that maps, locations, clues, distances, opening
          hours or user-created hunts are accurate or current, or that any place is safe, open or
          legal to visit. Location from your device can be wrong, and the app may not work without
          a signal. Safety features such as the speed check and the sunset warning are aids. They
          depend on your device and may not appear, and the absence of a warning does not mean a
          place or time is safe.</p>
      </LegalSection>

      <LegalSection id="release" title={numbered("release")}>
        <Conspicuous>
          <p>If you are 18 or older, you release {OPERATOR_NAME} and the people who build, run and
            review it from claims for injury, illness, loss or damage that arise from your use of
            {" "}{OPERATOR_NAME} or your visits to hunt locations,{" "}
            <span className="underline">including claims based on our own ordinary negligence (our
            carelessness)</span>, such as how we reviewed, listed or displayed a hunt.</p>
          <p>This includes claims about (a) the risks described in{" "}
            <a href={TERMS_SAFETY_ANCHOR} className={linkClass}>section 4</a>, (b) the condition of
            any place that we do not own or control, and (c) the conduct of other people, including
            other players and hunt creators.</p>
          <p>This release does not cover harm caused by our gross negligence, recklessness or
            intentional misconduct, and it does not apply to anyone under 18.</p>
        </Conspicuous>
      </LegalSection>

      <LegalSection id="indemnity" title={numbered("indemnity")}>
        <Conspicuous>
          <p>If you are 18 or older, you will defend and compensate {OPERATOR_NAME} and the people
            who build, run and review it against claims by other people that arise from (a) a hunt
            you created, where you broke the creator rules in{" "}
            <a href={TERMS_CREATOR_ANCHOR} className={linkClass}>section 6</a>, or (b) your
            breaking the law or these terms. This does not apply to claims caused by our own gross
            negligence or intentional misconduct.</p>
        </Conspicuous>
      </LegalSection>

      <LegalSection id="liability" title={numbered("liability")}>
        <Conspicuous>
          <p>To the fullest extent the law allows:</p>
          <ul>
            <li>we are not liable for indirect, incidental, special, consequential or punitive
              damages, or for lost profits or data, and</li>
            <li>our total liability to you for all claims about {OPERATOR_NAME} is limited to
              {" "}<span className="underline">$100</span>.</li>
          </ul>
          <p>These limits do not apply to harm caused by our gross negligence or intentional
            misconduct, or to anything the law does not let us limit. Some places do not allow these
            limits, so they may not all apply to you.</p>
        </Conspicuous>
      </LegalSection>

      <LegalSection id="disputes" title={numbered("disputes")}>
        <ul>
          <li><strong>Talk to us first.</strong>{" "}Before filing any claim, email us at{" "}
            <ContactEmail /> with a short description and give us 30 days to try to resolve
            it.</li>
          <li><strong>{GOVERNING_STATE} law.</strong>{" "}{GOVERNING_STATE} law governs these terms
            and any dispute about {OPERATOR_NAME}, without regard to conflict-of-law rules.</li>
          <li><strong>Where.</strong>{" "}Any lawsuit must be brought in the state or federal courts
            located in Utah County, {GOVERNING_STATE}, and you and we agree to those courts&apos;
            jurisdiction. Either of us may use small claims court instead if the claim
            qualifies.</li>
        </ul>
      </LegalSection>

      <LegalSection id="changes" title={numbered("changes")}>
        <p>We may change these terms as {OPERATOR_NAME} changes. For a material change, we will
          show you a short summary of what changed in the app and ask you to accept the new version
          before you play again. If you do not accept it, you can delete your account. The date at the top of this
          page shows which version this is.</p>
      </LegalSection>

      <LegalSection id="general" title={numbered("general")}>
        <p>If a court finds part of these terms unenforceable, the rest still applies, and the
          unenforceable part is limited only as much as needed. These terms, the{" "}
          <Link href={PRIVACY_PATH} className={linkClass}>Privacy Policy</Link>{" "}and the{" "}
          <Link href={CREATOR_GUIDELINES_PATH} className={linkClass}>Creator Guidelines</Link>{" "}
          are the whole agreement between you and us about {OPERATOR_NAME}. If we don&apos;t enforce
          a term right away, we have not given it up. We may transfer these terms to a company that
          takes over running {OPERATOR_NAME}, and we will tell you if we do. Sections 4, 6, 13 to 17
          and 19 continue after your account ends.</p>
      </LegalSection>

      <LegalSection id="contact" title={numbered("contact")}>
        <p>Questions about these terms, or something to report: <ContactEmail />. You can also
          review our{" "}
          <Link href={COMPLIANCE_PATH} className={linkClass}>Federal &amp; State Compliance
          summary</Link>.</p>
        <p><strong>Electronic communications (CAN-SPAM &amp; FTC).</strong>{" "}We send
          transactional emails needed for your account, safety or legal notices. Any optional
          marketing or re-engagement messages include an unsubscribe link or opt-out in{" "}
          <strong>Settings</strong>, and we comply with the Federal Trade Commission (FTC) Act and
          CAN-SPAM Act.</p>
      </LegalSection>
    </LegalPage>
  );
}
