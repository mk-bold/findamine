import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import PricingCards from "@/components/billing/pricing-cards";
import { BackButton } from "@/components/ui/back-button";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Start free for up to 15 players per hunt, or upgrade for larger classes, campus events, and school districts.",
  alternates: { canonical: "https://findamine.app/pricing" },
};

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const { checkout } = await searchParams;

  return (
    <main className="min-h-screen bg-[#FEFCF6] px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-6xl">
        <header className="mb-10">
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
            Simple, educator-friendly pricing
          </h1>
          <p className="mt-2 max-w-2xl text-base text-gray-600">
            Players always play for free, and small hunts up to 15 players are free forever. Upgrade
            when you need larger groups, FindBot AI hunt authoring, or school-wide licensing.
          </p>
        </header>

        <PricingCards checkoutParam={checkout} />
      </div>
    </main>
  );
}
