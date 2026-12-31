import Link from "next/link";
import { FEEDBACK_PATH } from "@/lib/feedback/app-feedback";
import Image from "next/image";
import { BackButton } from "@/components/ui/back-button";
import {
  COMPLIANCE_PATH,
  CONTACT_EMAIL,
  CREATOR_GUIDELINES_PATH,
  LAST_UPDATED,
  PRIVACY_PATH,
  REMOVAL_REQUEST_PATH,
  SAFETY_PATH,
  TERMS_PATH,
  formatLegalDate,
} from "@/lib/constants/legal";

/**
 * Shared shell for the public legal and safety pages (/privacy, /terms,
 * /safety, /creators/guidelines). Server component, no auth: every one must
 * load for signed-out visitors, App Review and parents.
 */

export interface LegalSectionProps {
  id: string;
  title: string;
  children: React.ReactNode;
}

export function LegalSection({ id, title, children }: LegalSectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-6">
      <h2
        id={`${id}-heading`}
        className="font-[family-name:var(--font-display)] text-xl font-semibold text-gray-900 mb-3"
      >
        {title}
      </h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-gray-700 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_strong]:text-gray-900">
        {children}
      </div>
    </section>
  );
}

export function ContactEmail() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-brand hover:underline">
      {CONTACT_EMAIL}
    </a>
  );
}

interface LegalPageProps {
  title: string;
  intro: React.ReactNode;
  sections: ReadonlyArray<{ id: string; title: string }>;
  children: React.ReactNode;
  /** ISO date shown as "Last updated". Defaults to the terms and privacy date. */
  lastUpdated?: string;
}

export default function LegalPage({ title, intro, sections, children, lastUpdated = LAST_UPDATED }: LegalPageProps) {
  return (
    <main className="min-h-screen bg-[#FEFCF6] px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-3xl">
        <header className="mb-8">
          {/* First thing on the page: players reach these from sign-up, Profile
              and Settings, and the app shells have no browser back button. */}
          <div className="mb-6">
            <BackButton fallbackHref="/" />
          </div>
          <Link href="/" className="inline-block mb-6">
            <Image
              src="/logo-findamine.png"
              alt="findamine home"
              width={160}
              height={33}
              className="h-auto"
              style={{ objectFit: "contain" }}
            />
          </Link>
          <h1 className="font-[family-name:var(--font-display)] text-3xl sm:text-4xl font-bold text-gray-900">
            {title}
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            Last updated <time dateTime={lastUpdated}>{formatLegalDate(lastUpdated)}</time>
          </p>
          <div className="mt-4 text-[15px] leading-relaxed text-gray-700 space-y-3">{intro}</div>
        </header>

        <nav aria-label="On this page" className="mb-8 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">On this page</p>
          {/* CSS columns (not a grid) so the list reads down each column, and a
              fixed-width, tabular-figure number so "10." lines up with "9.". */}
          <ol className="list-none text-sm sm:columns-2 sm:gap-x-6">
            {sections.map((s, i) => (
              <li key={s.id} className="flex break-inside-avoid">
                <span aria-hidden="true" className="flex min-h-8 w-7 shrink-0 items-center justify-end pr-2 tabular-nums text-gray-400">
                  {i + 1}.
                </span>
                <a href={`#${s.id}`} className="flex min-h-8 items-center text-gray-700 hover:text-brand hover:underline">
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <article className="rounded-2xl border border-gray-100 bg-white p-6 sm:p-8 shadow-sm space-y-10">
          {children}
        </article>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-4 text-sm text-gray-500">
          <p>
            Questions? <ContactEmail />
          </p>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-5">
            <Link href="/" className="inline-flex min-h-8 items-center hover:text-gray-700">Home</Link>
            <Link href={PRIVACY_PATH} className="inline-flex min-h-8 items-center hover:text-gray-700">Privacy Policy</Link>
            <Link href={TERMS_PATH} className="inline-flex min-h-8 items-center hover:text-gray-700">Terms of Use</Link>
            <Link href={COMPLIANCE_PATH} className="inline-flex min-h-8 items-center hover:text-gray-700">Compliance</Link>
            <Link href={SAFETY_PATH} className="inline-flex min-h-8 items-center hover:text-gray-700">How to play safely</Link>
            <Link href={CREATOR_GUIDELINES_PATH} className="inline-flex min-h-8 items-center hover:text-gray-700">Creator guidelines</Link>
            <Link href={REMOVAL_REQUEST_PATH} className="inline-flex min-h-8 items-center hover:text-gray-700">Ask to move a stop</Link>
            <Link href={FEEDBACK_PATH} className="inline-flex min-h-8 items-center hover:text-gray-700">Send feedback</Link>
            <Link href="/register" className="inline-flex min-h-8 items-center hover:text-gray-700">Create account</Link>
            <a
              href="https://www.linkedin.com/company/agentic-learning-llc/"
              className="inline-flex min-h-8 items-center hover:text-gray-700"
            >
              Agentic Learning LLC on LinkedIn
            </a>
          </nav>
        </footer>
      </div>
    </main>
  );
}
