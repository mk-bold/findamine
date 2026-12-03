import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BackButton } from "@/components/ui/back-button";
import LegalLinks from "@/components/legal/legal-links";
import { FeedbackForm } from "@/components/feedback/feedback-form";
import { getViewerRow } from "@/lib/auth/viewer";
import { cleanPath, isFeedbackType, mayOfferContact } from "@/lib/feedback/app-feedback";

export const metadata: Metadata = {
  title: "Send Feedback",
  description: "Tell the Findamine team when something doesn't work, or share an idea or a question.",
  alternates: { canonical: "https://findamine.app/feedback" },
};

/**
 * Public feedback page. Open to everyone, signed in or not (a broken sign-in
 * is exactly when someone needs it). Linked from the top bar, Profile, the
 * public footer, error screens, failed loads and the app's offline screen.
 *
 * ?type= prefills the kind; ?from= is the page the person came from (path
 * only, no query).
 */
export default async function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; from?: string }>;
}) {
  const [{ type, from }, viewer] = await Promise.all([searchParams, getViewerRow().catch(() => null)]);
  // Same accounts the API treats as signed out (getAuthUser): blocked or waiting for consent.
  const signedIn = !!viewer && !["suspended", "banned", "inactive", "pending_consent"].includes(viewer.status);
  const offerContact = signedIn && mayOfferContact(viewer);

  return (
    <main className="min-h-screen bg-[#FEFCF6] px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-xl">
        <div className="mb-6">
          <BackButton fallbackHref={signedIn ? "/dashboard" : "/"} />
        </div>
        <Link href="/" className="mb-6 inline-block">
          <Image
            src="/logo-findamine.png"
            alt="findamine home"
            width={160}
            height={33}
            className="h-auto"
            style={{ objectFit: "contain" }}
          />
        </Link>
        <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold text-gray-900">Send feedback</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-gray-700">
          Something not working? Have an idea? Tell us. We read every message.
        </p>

        <div className="mt-6 rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
          <FeedbackForm
            initialType={isFeedbackType(type) ? type : undefined}
            fromPath={cleanPath(from)}
            offerContact={offerContact}
            signedIn={signedIn}
          />
        </div>

        <LegalLinks className="mt-6" />
      </div>
    </main>
  );
}
