import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { ContactEmail, LegalSection } from "@/components/legal/legal-page";
import {
  CONTACT_PHONE,
  GOVERNING_STATE,
  MAILING_ADDRESS,
  OPERATOR_LEGAL_FORM,
  OPERATOR_LEGAL_NAME,
  OPERATOR_NAME,
  PRIVACY_PATH,
  REMOVAL_REQUEST_PATH,
  SAFETY_PATH,
  TERMS_PATH,
} from "@/lib/constants/legal";

export const metadata: Metadata = {
  title: "Legal & Regulatory Compliance",
  description:
    "How Agentic Learning LLC complies with Federal, State, and safety regulations for Findamine.",
  alternates: { canonical: "https://findamine.app/compliance" },
};

interface ComplianceRow {
  jurisdiction: string;
  statute: string;
  status: string;
  requirement: string;
  control: string;
}

const COMPLIANCE_ROWS: readonly ComplianceRow[] = [
  {
    jurisdiction: "U.S. Federal",
    statute: "COPPA (15 U.S.C. §§ 6501–6506; 16 C.F.R. Part 312)",
    status: "Implemented",
    requirement:
      "Verifiable parental/teacher consent before collecting data from children under 13; data minimization; parental access and deletion.",
    control:
      "Under-13 self-signup blocked; adult-initiated registration + email consent gate; child accounts never store precise coordinates, upload photos, or upload audio; parent account deletion cascades to child/teen accounts.",
  },
  {
    jurisdiction: "U.S. Federal",
    statute: "FERPA (20 U.S.C. § 1232g; 34 C.F.R. Part 99)",
    status: "Implemented",
    requirement:
      "Protect student education records when used by schools or teachers; prohibit unauthorized commercial use.",
    control:
      "Schools/teachers act as authorized school officials; class roster and student gameplay data are restricted to educational use, never sold, never used for targeted ads, and never used to train AI models.",
  },
  {
    jurisdiction: "U.S. Federal",
    statute: "Common Rule / IRB Research Protections (45 C.F.R. Part 46)",
    status: "Implemented",
    requirement:
      "Voluntary informed consent for human-subjects research; adult eligibility; right to withdraw without penalty.",
    control:
      "Restricted to adults (18+) with separate in-app consent; teens and children are excluded; de-identified export and one-click withdrawal in Settings.",
  },
  {
    jurisdiction: "U.S. Federal",
    statute: "DMCA Safe Harbor (17 U.S.C. § 512)",
    status: "Policy Active (USCO Filing Pending)",
    requirement:
      "Designated copyright agent, takedown process for user-submitted content, and repeat-infringer policy.",
    control:
      "Designated Copyright Agent published in Terms of Use (support@findamine.app, 292 W Isabel Ln, Provo, UT 84604, 801-674-5159); moderation removal workflow and repeat-infringer termination.",
  },
  {
    jurisdiction: "U.S. Federal",
    statute: "CAN-SPAM Act (15 U.S.C. §§ 7701–7713) & FTC Act (15 U.S.C. § 45)",
    status: "Implemented",
    requirement:
      "Truthful disclosures, clear separation of transactional vs. promotional email, and working opt-out.",
    control:
      "Transactional auth/safety emails separated from optional re-engagement nudges; unsubscribe/notification controls in Settings; accurate privacy and safety disclosures.",
  },
  {
    jurisdiction: "U.S. Federal / Industry",
    statute: "AI & FindBot Governance Policy",
    status: "Implemented",
    requirement:
      "Clear AI disclaimers and protection of user and student data from third-party model training.",
    control:
      "FindBot is draft-only for hunt creators; optional AI photo check is opt-in for adults only; user and student content is never used to train AI models.",
  },
  {
    jurisdiction: "Utah",
    statute: "Utah Consumer Privacy Act (UCPA, Utah Code Ann. § 13-61-101 et seq.)",
    status: "Implemented",
    requirement:
      "Access, deletion, portability, and right to opt out of data sales or targeted advertising.",
    control:
      "Agentic Learning LLC does not sell personal data or run targeted ads; self-serve deletion in Settings and export/access requests via support@findamine.app.",
  },
  {
    jurisdiction: "Utah",
    statute: "Utah Outdoor Liability & Tort Law (Utah Code Ann. § 78B-5-818)",
    status: "Implemented (Attorney Review Pending)",
    requirement:
      "Clear assumption-of-risk notice, adult-only ordinary-negligence release, gross-negligence carve-out, and venue.",
    control:
      "Conspicuous #risk, #release, #indemnity, and #liability sections in Terms of Use; gross negligence/intentional misconduct and minors excluded; $100 cap; Utah County courts.",
  },
  {
    jurisdiction: "California",
    statute: "CCPA / CPRA (Cal. Civ. Code § 1798.100 et seq.)",
    status: "Implemented",
    requirement:
      "Right to know/access, correct, delete, portable copy, opt out of sale/sharing, and non-discrimination.",
    control:
      "Explicit CCPA/CPRA disclosures in Privacy Policy; zero sale or cross-context behavioral sharing; equal service regardless of privacy-rights exercise.",
  },
  {
    jurisdiction: "Property & Safety",
    statute: "Private-Property 40m Removal Promise & COPPA Data Retention",
    status: "Implemented",
    requirement:
      "Rapid removal of hunt stops on or near private homes and bounded retention of arrival/photo data.",
    control:
      "Public /removal-request form with 2-business-day SLA and 40-meter private-home removal rule; daily safety-alerts cron scrubs arrival coordinates and stop photos after 12 months.",
  },
  {
    jurisdiction: "International",
    statute: "GDPR / UK GDPR Core Principles (Arts. 5, 6, 17, 20)",
    status: "Implemented",
    requirement:
      "Data minimization, encryption in transit/at rest, right to erasure, and data portability.",
    control:
      "Row-Level Security (RLS) in Supabase, encrypted TLS/storage, Exif stripping on media, one-step account deletion, and GDPR export/deletion request endpoints.",
  },
];

const SECTIONS = [
  { id: "overview", title: "Operator & scope" },
  { id: "matrix", title: "Federal, State & safety compliance matrix" },
  { id: "links", title: "Related legal & safety pages" },
];

export default function CompliancePage() {
  return (
    <LegalPage
      title="Legal & Regulatory Compliance"
      intro={
        <>
          <p>
            This page summarizes how {OPERATOR_LEGAL_NAME} ({OPERATOR_LEGAL_FORM}) complies with
            applicable U.S. Federal, {GOVERNING_STATE}, California, and international privacy,
            child-safety, and outdoor-activity requirements for {OPERATOR_NAME}.
          </p>
        </>
      }
      sections={SECTIONS}
    >
      <LegalSection id="overview" title="1. Operator & scope">
        <p>
          <strong>Legal Operator:</strong> {OPERATOR_LEGAL_NAME} ({OPERATOR_LEGAL_FORM})
          <br />
          <strong>Mailing Address:</strong> {MAILING_ADDRESS}
          <br />
          <strong>Contact:</strong> <ContactEmail /> · {CONTACT_PHONE}
        </p>
      </LegalSection>

      <LegalSection id="matrix" title="2. Federal, State & safety compliance matrix">
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="min-w-full divide-y divide-gray-200 text-left text-xs sm:text-sm">
            <thead className="bg-gray-50 font-semibold text-gray-900">
              <tr>
                <th className="px-3 py-2.5">Jurisdiction</th>
                <th className="px-3 py-2.5">Statute &amp; Citation</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Requirement</th>
                <th className="px-3 py-2.5">Findamine Code &amp; Operational Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white align-top">
              {COMPLIANCE_ROWS.map((row) => (
                <tr key={row.statute}>
                  <td className="px-3 py-3 font-medium text-gray-900 whitespace-nowrap">
                    {row.jurisdiction}
                  </td>
                  <td className="px-3 py-3 text-gray-900">{row.statute}</td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className="inline-flex rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-800 border border-green-200">
                      {row.status}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-gray-700">{row.requirement}</td>
                  <td className="px-3 py-3 text-gray-700">{row.control}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </LegalSection>

      <LegalSection id="links" title="3. Related legal & safety pages">
        <ul>
          <li>
            <Link href={TERMS_PATH} className="font-medium text-brand hover:underline">
              Terms of Use
            </Link>{" "}
            (safety risks, creator rules, DMCA agent, AI disclaimers, liability &amp; disputes)
          </li>
          <li>
            <Link href={PRIVACY_PATH} className="font-medium text-brand hover:underline">
              Privacy Policy
            </Link>{" "}
            (COPPA, FERPA, research consent, UCPA/CCPA-CPRA rights, retention &amp; deletion)
          </li>
          <li>
            <Link href={SAFETY_PATH} className="font-medium text-brand hover:underline">
              How to play safely
            </Link>{" "}
            and{" "}
            <Link href={REMOVAL_REQUEST_PATH} className="font-medium text-brand hover:underline">
              Property-owner removal request form
            </Link>
          </li>
        </ul>
      </LegalSection>
    </LegalPage>
  );
}
