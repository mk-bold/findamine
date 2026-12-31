"use client";

import { AD_POLICY_CONFIG } from "@/lib/ads/policy";

interface CapacitorAdMobPlugin {
  initialize?: (opts: { initializeForTesting?: boolean }) => Promise<void>;
  showBanner?: (opts: {
    adId: string;
    adSize: string;
    position: string;
    isTesting?: boolean;
    npa?: boolean;
    maxAdContentRating?: "G" | "PG" | "T" | "MA";
  }) => Promise<void>;
  removeBanner?: () => Promise<void>;
}

function getAdMobPlugin(): CapacitorAdMobPlugin | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { AdMob?: CapacitorAdMobPlugin } };
  }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.AdMob ?? null;
}

function getPlatformAdUnitId(): string {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/i.test(ua);
  return isIos
    ? (process.env.NEXT_PUBLIC_ADMOB_BANNER_IOS ?? "").trim()
    : (process.env.NEXT_PUBLIC_ADMOB_BANNER_ANDROID ?? "").trim();
}

/**
 * Strictly gated AdMob initializer for Capacitor mobile shells.
 * Never initializes or loads AdMob when `eligible` is false (under-13, child,
 * signed-out, or paid ad-free user). Always enforces `maxAdContentRating: 'G'`.
 */
export async function initGatedAdMobBanner(
  eligible: boolean,
  pluginOverride?: CapacitorAdMobPlugin | null,
  adUnitOverride?: string
): Promise<boolean> {
  if (!eligible) return false;
  const admob = pluginOverride !== undefined ? pluginOverride : getAdMobPlugin();
  const adId = (adUnitOverride ?? getPlatformAdUnitId()).trim();
  if (!admob?.initialize || !admob?.showBanner || !adId) return false;

  await admob.initialize({ initializeForTesting: false });
  await admob.showBanner({
    adId,
    adSize: "BANNER",
    position: "BOTTOM_CENTER",
    isTesting: false,
    npa: true,
    maxAdContentRating: AD_POLICY_CONFIG.maxAdContentRating,
  });
  return true;
}

export async function teardownAdMobBanner(
  pluginOverride?: CapacitorAdMobPlugin | null
): Promise<void> {
  const admob = pluginOverride !== undefined ? pluginOverride : getAdMobPlugin();
  if (!admob?.removeBanner) return;
  await admob.removeBanner().catch(() => {});
}
