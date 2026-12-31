"use client";

import { useEffect } from "react";
import { getTextAdForDisplay, SPONSOR_INQUIRY_HREF } from "@/lib/ads/policy";
import { initGatedAdMobBanner, teardownAdMobBanner } from "@/lib/ads/mobile-admob";
import { isNativeApp } from "@/lib/native/platform";

interface SponsoredCardProps {
  /** Computed server-side via canShowAdsForUser(). Never true for <13 or paid users. */
  eligible: boolean;
  /** Deterministic seed (e.g., user id) for rotating House Ads without hydration mismatch. */
  seed?: string;
}

/**
 * Quiet, text-only "Sponsored" card for free 13+ users on web, and strictly
 * G-rated AdMob gate on native mobile. Renders nothing and loads zero scripts
 * when `eligible` is false.
 */
export default function SponsoredCard({ eligible, seed }: SponsoredCardProps) {
  useEffect(() => {
    if (!eligible) return;
    if (!isNativeApp()) return;
    void initGatedAdMobBanner(true);
    return () => {
      void teardownAdMobBanner();
    };
  }, [eligible]);

  if (!eligible) return null;
  if (isNativeApp()) return null;

  const ad = getTextAdForDisplay(seed);

  return (
    <aside
      aria-label="Sponsored"
      className="mx-auto my-4 max-w-2xl rounded-xl border border-gray-200/80 bg-gray-50/70 px-4 py-3 text-xs text-gray-600"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-medium uppercase tracking-wider text-[10px] text-gray-400">
            Sponsored
          </span>
          <a
            href={SPONSOR_INQUIRY_HREF}
            className="text-[11px] text-gray-400 hover:text-gray-600 hover:underline"
          >
            Sponsor this slot &rarr;
          </a>
        </div>
        <span className="text-[11px] text-gray-400">{ad.domain}</span>
      </div>
      <a
        href={ad.href}
        rel="noopener noreferrer sponsored"
        className="block space-y-0.5 hover:underline"
      >
        <p className="truncate font-medium text-gray-800">{ad.title}</p>
        <p className="truncate text-gray-500">{ad.description}</p>
      </a>
    </aside>
  );
}
