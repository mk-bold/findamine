import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The legal shell carries the Back control, which reads the router.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }) }));

import PrivacyPolicyPage from "@/app/privacy/page";
import TermsOfUsePage from "@/app/terms/page";
import {
  CONTACT_EMAIL,
  LAST_UPDATED,
  OPERATOR_LEGAL_NAME,
  TERMS_CHANGE_SUMMARY,
  TERMS_CREATOR_ANCHOR,
  TERMS_CREATOR_SECTION_TITLE,
  TERMS_REACCEPT_REQUIRED_VERSION,
  TERMS_SAFETY_ANCHOR,
  TERMS_SAFETY_SECTION_TITLE,
  TERMS_VERSION,
  formatLegalDate,
} from "@/lib/constants/legal";
import { HOME_REMOVAL_RADIUS_METERS, REMOVAL_RESPONSE_BUSINESS_DAYS } from "@/lib/safety/stop-reports";

const privacyHtml = renderToStaticMarkup(createElement(PrivacyPolicyPage));
const termsHtml = renderToStaticMarkup(createElement(TermsOfUsePage));

describe("formatLegalDate", () => {
  it("formats an ISO date without timezone drift", () => {
    expect(formatLegalDate("2026-10-15")).toBe("October 15, 2026");
  });

  it("returns the input unchanged when it is not a date", () => {
    expect(formatLegalDate("not-a-date")).toBe("not-a-date");
  });
});

describe.each([
  ["privacy", privacyHtml],
  ["terms", termsHtml],
])("%s page", (_name, html) => {
  it("shows the contact address and last-updated date", () => {
    expect(html).toContain(`mailto:${CONTACT_EMAIL}`);
    expect(html).toContain(`dateTime="${LAST_UPDATED}"`);
  });

  it("links to both legal pages", () => {
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
  });

  it("does not claim the app is operated by the university", () => {
    expect(html).not.toMatch(/developed by Brigham Young/i);
    expect(html).not.toMatch(/ages 7-15/i);
  });
});

describe("privacy policy content", () => {
  it("covers the disclosures App Review and COPPA need", () => {
    expect(privacyHtml).toContain("Settings → Delete account");
    // Withdrawal path names the Settings row as it is labelled in the app.
    expect(privacyHtml).toContain("Settings → Research participation");
    expect(privacyHtml).toContain("COPPA");
    expect(privacyHtml).toMatch(/do not sell/i);
    for (const provider of ["Supabase", "Vercel", "Anthropic", "OpenAI", "Google Maps", "Resend", "Upstash"]) {
      expect(privacyHtml).toContain(provider);
    }
  });

  it("says spoken answers are uploaded privately, except on children's accounts", () => {
    expect(privacyHtml).not.toMatch(/The recording stays on your device/);
    expect(privacyHtml).toMatch(/Recordings from teen and adult\s+accounts are uploaded to private storage/);
    expect(privacyHtml).toMatch(/Recordings\s+made on children&#x27;s accounts \(under 13\) stay on the device/);
  });
});

/** Collapse the source line breaks so phrases can be matched across them. */
const flat = (html: string) => html.replace(/\s+/g, " ");
const privacy = flat(privacyHtml);
const terms = flat(termsHtml);

describe("privacy policy: features added since the first draft", () => {
  it("does not store children's precise location", () => {
    expect(privacy).not.toMatch(/For all photo challenges we record the time and the location/);
    expect(privacy).not.toMatch(/arrival locations at hunt stops/);
    expect(privacy).toMatch(/how far from it they were \(not their precise location\)/);
    expect(privacy).toMatch(/does not store the child&#x27;s coordinates/);
    expect(privacy).toMatch(/Children never upload photos or recordings/);
  });

  it("describes blocking", () => {
    expect(privacy).toContain("Settings → Blocked players");
    expect(privacy).toMatch(/neither of you sees the other&#x27;s chat messages, kudos, wall posts or shoutouts/);
    expect(privacy).toMatch(/any friendship between you is removed/);
  });

  it("describes reports, their content snapshot and the admin alert", () => {
    expect(privacy).toMatch(/a copy of its text/);
    expect(privacy).toMatch(/Only Findamine administrators can see reports/);
    expect(privacy).toMatch(/contains no reported content and no names/);
  });

  it("describes the content filter", () => {
    expect(privacy).toMatch(/display names, team names and hunt text\) is checked automatically/);
  });

  it("describes non-participant privacy defaults instead of 'may be visible to everyone'", () => {
    expect(privacy).not.toMatch(/it may be visible to everyone/);
    expect(privacy).toMatch(/nothing is shown to everyone/);
  });

  it("describes the date-of-birth requirement and participant-only study rules", () => {
    expect(privacy).not.toMatch(/confirm in the consent screen that you are 18 or older/);
    expect(privacy).toMatch(/consent screen asks for your date of birth before you can join/);
    expect(privacy).toMatch(/use it only to confirm that you are 18 or older/);
    expect(privacy).toMatch(/These study rules apply only to participants/);
  });

  it("describes the safety and agreement records instead of the retired first-hunt notice", () => {
    expect(privacy).not.toMatch(/acknowledged the safety notice shown before your first hunt/);
    expect(privacy).toMatch(/Safety and agreement records/);
  });

  it("says catalogue listing happens after review", () => {
    expect(privacy).toMatch(/public hunt catalogue once a Findamine reviewer has approved them/);
  });

  it("describes what account deletion deletes, de-identifies and keeps", () => {
    expect(privacy).toMatch(/placeholder named &quot;Deleted user&quot;/);
    expect(privacy).toMatch(/Keep reports about your content<\/strong>, including the copy of the reported content/);
    expect(privacy).toMatch(/Keep de-identified research records/);
    expect(privacy).toMatch(/reduced to the date, the version and whether consent was given/);
    expect(privacy).toMatch(/the child and teen accounts you created are deleted/);
  });
});

describe("terms of use content", () => {
  it("states zero tolerance for objectionable content and how to report it", () => {
    expect(termsHtml).toMatch(/zero tolerance for objectionable content and abusive users/i);
    expect(termsHtml).toMatch(/report/i);
    expect(termsHtml).toMatch(/private property/i);
  });

  it("lists where reporting is available and that admins review reports", () => {
    expect(terms).toMatch(/chat messages, kudos, player profiles and hunt stops/);
    expect(terms).toMatch(/Reports are reviewed by Findamine administrators/);
  });

  it("describes blocking, the content filter and connected-only kudos", () => {
    expect(terms).toContain("Settings → Blocked players");
    expect(terms).toMatch(/refuses text that contains objectionable words/);
    expect(terms).toMatch(/Kudos can only be sent to people you are connected with/);
  });

  it("describes hunt review for creators", () => {
    expect(terms).toMatch(/We record what you confirmed, and when/);
    expect(terms).toMatch(/goes into a review queue/);
    expect(terms).toMatch(/it leaves the catalogue and goes back for review/);
  });

  it("explains that shared content survives account deletion and parent deletion covers children", () => {
    expect(terms).toMatch(/shown as by &quot;Deleted user&quot;/);
    expect(terms).toMatch(/also deletes the child and teen accounts you created/);
  });
});

/** The page's visible text: tags removed, whitespace collapsed. */
const textOf = (html: string) => flat(html.replace(/<[^>]+>/g, ""));
const termsText = textOf(termsHtml);
const privacyText = textOf(privacyHtml);

/** The HTML inside one LegalSection, after its heading. */
function sectionBody(html: string, id: string): string {
  const match = html.match(new RegExp(`<section id="${id}"[^>]*>(<h2[^>]*>.*?</h2>)<div[^>]*>(.*?)</div></section>`, "s"));
  if (!match) throw new Error(`No section #${id}`);
  return match[2];
}
function sectionHeading(html: string, id: string): string {
  const match = html.match(new RegExp(`<h2 id="${id}-heading"[^>]*>(.*?)</h2>`, "s"));
  if (!match) throw new Error(`No heading for #${id}`);
  return match[1];
}

/**
 * The research wording is tied to the IRB approval. These are the sections as
 * they rendered before the safety and liability rewrite (commit 36fee84).
 * They must not change.
 */
const TERMS_RESEARCH_BEFORE =
  '<p>Findamine is being used in a student honors research project at Brigham Young University. Taking part is completely voluntary, is open only to adults (18 or older), and requires your separate consent in the app. If your account has no date of birth, the consent screen asks for it before you can join; it is used only to confirm that you are 18 or older. Saying no will not affect your grade, your standing in any class, or how you can use Findamine, and you can withdraw at any time. See section 5 of the <a class="text-brand hover:underline" href="/privacy">Privacy Policy</a> for details.</p>';
const PRIVACY_RESEARCH_BEFORE =
  '<p>Findamine is being used in a student honors research project at Brigham Young University about how people manage privacy settings in an app. Findamine itself is not operated by the university.</p><ul><li><strong>Only adults (18 or older) can take part</strong>, and only if they say yes in the consent screen shown in the app. Children, teens and Findamine staff are never invited. If your account has no date of birth (parent, teacher and hunt-creator accounts), the consent screen asks for your date of birth before you can join. We save it to your account and use it only to confirm that you are 18 or older; if it shows you are under 18, you are not enrolled and nothing is saved. Saying no does not change how you can use Findamine.</li><li>If you take part, the study uses how you use the privacy settings (what you change and when), your general activity such as hunts played and points earned, and your answers to three short questionnaires.</li><li>Participants may see different versions of some features, such as how privacy settings are laid out or set by default, or whether referral rewards depend on what your profile shows. These study rules apply only to participants. The study&#x27;s debrief explains this in full.</li><li>Study data is used only for the research and is reported for the group as a whole, never in a way that identifies you.</li><li>You can withdraw at any time in the app under Settings → Research participation, or by contacting us. Study data collection stops from that point.</li></ul><p>If you do not consent, no study data is collected about you.</p>';

describe("research wording (IRB) is unchanged", () => {
  it("keeps the terms research section word for word, renumbered only", () => {
    expect(sectionBody(termsHtml, "research")).toBe(TERMS_RESEARCH_BEFORE);
    expect(sectionHeading(termsHtml, "research")).toBe("11. Research participation");
  });

  it("keeps the privacy research section word for word, still section 5", () => {
    expect(sectionBody(privacyHtml, "research")).toBe(PRIVACY_RESEARCH_BEFORE);
    expect(sectionHeading(privacyHtml, "research")).toBe("5. The research study");
  });
});

describe("terms of use: safety and liability rewrite", () => {
  it("names the operator as the Utah LLC on both pages", () => {
    expect(OPERATOR_LEGAL_NAME).toBe("Agentic Learning LLC");
    expect(termsText).toMatch(/agreement between you and Agentic Learning LLC, a Utah limited liability company/);
    expect(privacyText).toMatch(/run by Agentic Learning LLC, a Utah limited liability company, which is responsible/);
    expect(termsText).not.toMatch(/Mark Keith/);
    expect(privacyText).not.toMatch(/Mark Keith/);
  });

  it("has the twenty sections in the planned order", () => {
    const ids = [...termsHtml.matchAll(/<section id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual([
      "agreement", "accounts", "parents", "risk", "safety", "creator-rules", "conduct", "content",
      "moderation", "findbot", "research", "ending", "disclaimers", "release", "indemnity",
      "liability", "disputes", "changes", "general", "contact",
    ]);
  });

  it("has the #risk and creator-rules sections the briefing and checklist link to", () => {
    expect(TERMS_SAFETY_ANCHOR).toBe("#risk");
    expect(sectionHeading(termsHtml, TERMS_SAFETY_ANCHOR.slice(1))).toBe(`4. ${TERMS_SAFETY_SECTION_TITLE}`);
    expect(TERMS_SAFETY_SECTION_TITLE).toBe("Your safety and the risks you accept");
    expect(sectionHeading(termsHtml, TERMS_CREATOR_ANCHOR.slice(1))).toBe(`6. ${TERMS_CREATOR_SECTION_TITLE}`);
    // The old "#safety" anchor still exists, so links already sent keep working.
    expect(termsHtml).toContain('<section id="safety"');
  });

  it("names the risks, including death, and says it is not an emergency service", () => {
    const risk = textOf(sectionBody(termsHtml, "risk"));
    expect(risk).toMatch(/can cause injury, illness, property damage and, rarely, death/);
    expect(risk).toMatch(/A hunt is not a promise/);
    expect(risk).toMatch(/They do not visit stops/);
    expect(risk).toMatch(/call 911/);
    expect(risk).toMatch(/If you are 18 or older, you voluntarily accept the risks/);
  });

  it("releases our own ordinary negligence for adults only, never gross negligence", () => {
    const release = sectionBody(termsHtml, "release");
    expect(release).toContain("rounded-xl border-2"); // the conspicuous box
    const text = textOf(release);
    expect(text).toMatch(/If you are 18 or older, you release Findamine/);
    expect(text).toMatch(/including claims based on our own ordinary negligence/);
    expect(text).toMatch(/does not cover harm caused by our gross negligence, recklessness or intentional misconduct/);
    expect(text).toMatch(/does not apply to anyone under 18/);
  });

  it("keeps the indemnity narrow: adult creators who break the rules, and law-breaking", () => {
    const indemnity = textOf(sectionBody(termsHtml, "indemnity"));
    expect(indemnity).toMatch(/If you are 18 or older, you will defend and compensate/);
    expect(indemnity).toMatch(/where you broke the creator rules in section 6/);
    expect(indemnity).toMatch(/your breaking the law or these terms/);
  });

  it("caps liability at $100 with the carve-outs", () => {
    const liability = sectionBody(termsHtml, "liability");
    expect(liability).toContain("rounded-xl border-2");
    const text = textOf(liability);
    expect(text).toMatch(/our total liability to you for all claims about Findamine is limited to \$100\./);
    expect(text).toMatch(/do not apply to harm caused by our gross negligence or intentional misconduct/);
  });

  it("uses Utah law and Utah courts, a 30-day first step, and no arbitration or class waiver", () => {
    const disputes = textOf(sectionBody(termsHtml, "disputes"));
    expect(disputes).toMatch(/give us 30 days to try to resolve it/);
    expect(disputes).toMatch(/Utah law governs these terms/);
    expect(disputes).toMatch(/state or federal courts located in \[Utah County\], Utah/);
    expect(disputes).toMatch(/small claims court/);
    expect(termsText).not.toMatch(/arbitrat/i);
    expect(termsText).not.toMatch(/class action/i);
  });

  it("adds the parents and teachers, creator, FindBot and removal-request rules", () => {
    expect(termsText).toMatch(/agree to supervise the child&#x27;s play/);
    expect(termsText).toMatch(/Nothing in these terms asks a parent or guardian to give up a child/);
    expect(termsText).toMatch(/You have been to every stop, or know each place first-hand/);
    expect(termsText).toMatch(/approval is not a finding that a stop is safe or legal/);
    expect(termsText).toMatch(/Whoever publishes a hunt is responsible for every word in it/);
    expect(termsHtml).toContain('href="/creators/guidelines"');
    expect(termsHtml).toContain('href="/removal-request"');
  });

  it("states the property-owner promise with the numbers the code uses (D19)", () => {
    expect(termsText).toContain(`normally within ${REMOVAL_RESPONSE_BUSINESS_DAYS} business days`);
    expect(termsText).toContain(`within ${HOME_REMOVAL_RADIUS_METERS} meters of a private home`);
  });

  it("asks for fresh acceptance of material changes instead of 'continued use'", () => {
    expect(termsText).not.toMatch(/Continuing to use .* after a change means you accept/);
    expect(termsText).toMatch(/ask you to accept the new version before you play again/);
  });
});

describe("privacy policy: safety and liability additions", () => {
  it("describes terms, per-hunt, passenger and checklist records", () => {
    expect(privacyText).toMatch(/When you accept the Terms of Use, we record which version you accepted and when/);
    expect(privacyText).toMatch(/Each time you start a hunt, we record that the safety reminder was shown/);
    expect(privacyText).toMatch(/we record your answer and when, but not your speed or where you were/);
    expect(privacyText).toMatch(/the safety checklist you completed for each hunt, its version, and when/);
  });

  it("says plainly that no location, IP address or device ID is stored with them", () => {
    expect(privacyText).toMatch(/We do not store your location, your IP address or any device ID with these records/);
  });

  it("describes property-owner removal requests and app-store age signals", () => {
    expect(privacyText).toMatch(/Requests from property owners/);
    expect(privacyText).toMatch(/your name and email address, your connection to the place/);
    expect(privacyText).toMatch(/App store age signals/);
    expect(privacyText).toMatch(/The store sends an age range, not your date of birth/);
  });

  it("describes sunset and speed as on-device, and the child's reminder record", () => {
    expect(privacyText).toMatch(/Neither the speed nor the sunset calculation is sent to our servers/);
    expect(privacyText).toMatch(/When a child starts a hunt, we record only which hunt it was/);
  });

  it("matches deletion to migration 093 (D17) and names the COPPA operator", () => {
    // legal_acceptances stay with the "Deleted user" placeholder; safety_acknowledgements
    // cascade with play sessions, which account deletion removes.
    expect(privacyText).toMatch(/Keep agreement records \(section 1\), attributed only to &quot;Deleted user&quot;/);
    expect(privacyText).toMatch(/safety reminder is deleted with your play history/);
    expect(privacyText).toMatch(/Agentic Learning LLC is the operator responsible for children/);
  });
});

describe("re-acceptance sheet", () => {
  it("turns on with this version and has 4 to 6 short plain bullets", () => {
    expect(TERMS_REACCEPT_REQUIRED_VERSION).toBe(TERMS_VERSION);
    expect(TERMS_CHANGE_SUMMARY.length).toBeGreaterThanOrEqual(4);
    expect(TERMS_CHANGE_SUMMARY.length).toBeLessThanOrEqual(6);
    for (const line of TERMS_CHANGE_SUMMARY) {
      expect(line).not.toMatch(/[—–;]/);
      expect(line.length).toBeLessThanOrEqual(170);
    }
  });
});

describe("draft placeholders", () => {
  // Every [bracket] is a point the attorney or Mark must settle (plan
  // section 10). Before this text goes live, both lists must be empty.
  const brackets = (text: string) => [...text.matchAll(/\[[^\]]+\]/g)].map((m) => m[0]);

  it("lists the open points in the terms", () => {
    expect(brackets(termsText)).toEqual([
      "[Utah County]",
      "[Time limit. Attorney question Q8: whether to shorten the time to bring a claim, and to what.]",
      "[14]",
    ]);
  });

  it("lists the open points in the privacy policy", () => {
    expect(brackets(privacyText)).toEqual([
      "[Mailing address and phone number to be added.]",
      "[period]",
    ]);
  });
});

describe("style", () => {
  it("uses no em or en dashes on either page", () => {
    expect(termsText).not.toMatch(/[—–]/);
    expect(privacyText).not.toMatch(/[—–]/);
  });
});
