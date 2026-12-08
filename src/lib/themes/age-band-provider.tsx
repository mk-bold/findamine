"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { LazyMotion, MotionConfig } from "framer-motion";
import { type AgeBand, THEME_TOKENS, tokensToCssVars } from "./tokens";
import { LOOK_COOKIE, isLookChoice, type LookChoice } from "./looks";

// framer-motion's animation features load after first paint; `m` components
// render their initial state until then, so nothing blocks hydration.
const loadMotionFeatures = () => import("./motion-features").then((mod) => mod.default);

const VALID_BANDS: AgeBand[] = ["primary", "intermediate", "teen", "adult"];

interface AgeBandContextValue {
  band: AgeBand;
  setBand: (band: AgeBand) => void;
  /** The look in use, or null while looks are not released (band colours apply). */
  look: LookChoice | null;
  /** Switch look on this device. Paint only: the band and permissions do not change. */
  setLook: (look: LookChoice) => void;
}

const AgeBandContext = createContext<AgeBandContextValue>({
  band: "intermediate",
  setBand: () => {},
  look: null,
  setLook: () => {},
});

/** The `?look=` preview override in the current URL, if it names a real look. */
function readUrlLookOverride(): LookChoice | null {
  const override = new URLSearchParams(window.location.search).get("look");
  return isLookChoice(override) ? override : null;
}

/** Remember the look on this device for a year. A plain preference, not account data. */
function storeLook(look: LookChoice) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LOOK_COOKIE}=${look}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

/** The `?band=` preview override in the current URL, if it names a real band. */
function readUrlBandOverride(): AgeBand | null {
  const override = new URLSearchParams(window.location.search).get("band") as AgeBand | null;
  return override && VALID_BANDS.includes(override) ? override : null;
}

const subscribeToNothing = () => () => {};
const noOverrideOnServer = () => null;
const noLookOverrideOnServer = () => null;

export function useAgeBand() {
  return useContext(AgeBandContext);
}

export function AgeBandProvider({
  initialBand = "intermediate",
  initialLook = null,
  children,
}: {
  initialBand?: AgeBand;
  /** The look resolved on the server, or null while looks are not released. */
  initialLook?: LookChoice | null;
  children: React.ReactNode;
}) {
  const [baseBand] = useState<AgeBand>(initialBand);
  const looksOn = initialLook !== null;
  const [selectedLook, setSelectedLook] = useState<LookChoice | null>(null);
  const [readLookOverrideOnce] = useState(() => {
    let cached: LookChoice | null | undefined;
    return () => (cached === undefined ? (cached = readUrlLookOverride()) : cached);
  });
  const urlLook = useSyncExternalStore(subscribeToNothing, readLookOverrideOnce, noLookOverrideOnServer);
  const look = looksOn ? (selectedLook ?? urlLook ?? initialLook) : null;
  const setLook = useCallback((next: LookChoice) => {
    storeLook(next);
    setSelectedLook(next);
  }, []);
  // An explicit setBand() call wins over everything else.
  const [selectedBand, setBand] = useState<AgeBand | null>(null);

  // Support ?band= URL parameter for previewing age bands. Read once per mount
  // (as before), and only on the client after hydration: the server snapshot is
  // "no override", so server and first client render agree.
  const [readOverrideOnce] = useState(() => {
    let cached: AgeBand | null | undefined;
    return () => (cached === undefined ? (cached = readUrlBandOverride()) : cached);
  });
  const urlOverride = useSyncExternalStore(subscribeToNothing, readOverrideOnce, noOverrideOnServer);

  const band = selectedBand ?? urlOverride ?? baseBand;

  // Same tokens, inline on a layout-neutral wrapper: this is part of the server
  // HTML, so the subtree paints with the right theme before hydration instead of
  // flashing the default one. The <html> writes below cover everything outside
  // the wrapper (body, portals) as soon as React commits.
  //
  // With a look, colours come from the stylesheet (looks.generated.css), keyed
  // on the wrapper's data-look-root, so nothing is written inline.
  const wrapperStyle = useMemo(
    () =>
      (look
        ? { display: "contents", fontFamily: "var(--font-family)" }
        : {
            display: "contents",
            ...tokensToCssVars(THEME_TOKENS[band]),
            fontFamily: THEME_TOKENS[band].fontFamily,
          }) as CSSProperties,
    [band, look]
  );

  // Layout effect: runs before the browser paints the commit, so a band change
  // (or the client-side URL override) never shows one frame of the old theme.
  useLayoutEffect(() => {
    // Set data attribute on html element
    document.documentElement.setAttribute("data-age-band", band);

    if (look) {
      // The stylesheet does the rest. data-look on <html> is the fallback for
      // browsers without :has(); it comes off when the app shell unmounts so
      // the signed-out pages keep their own colours.
      document.documentElement.setAttribute("data-look", look);
      return () => document.documentElement.removeAttribute("data-look");
    }

    // Apply CSS custom properties
    const vars = tokensToCssVars(THEME_TOKENS[band]);
    for (const [key, value] of Object.entries(vars)) {
      document.documentElement.style.setProperty(key, value);
    }

    // Set font family only — do NOT set root font-size here.
    document.documentElement.style.fontFamily = THEME_TOKENS[band].fontFamily;
  }, [band, look]);

  return (
    <AgeBandContext.Provider value={{ band, setBand, look, setLook }}>
      {/* reducedMotion="user" makes every framer-motion animation honor the OS
          prefers-reduced-motion setting (opacity-only, no transforms). Combined
          with the global CSS guard + confetti gating, this completes C4. */}
      <LazyMotion features={loadMotionFeatures}>
        <MotionConfig reducedMotion="user">
          <div style={wrapperStyle} data-look-root={look ?? undefined}>
            {children}
          </div>
        </MotionConfig>
      </LazyMotion>
    </AgeBandContext.Provider>
  );
}
