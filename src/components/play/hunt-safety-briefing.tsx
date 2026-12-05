"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TERMS_PATH, TERMS_SAFETY_ANCHOR, TERMS_SAFETY_SECTION_TITLE } from "@/lib/constants/legal";
import { BRIEFING_COPY, briefingLines, type BriefingFacts } from "@/lib/play/safety";

interface HuntSafetyBriefingProps {
  /** The hunt-specific facts the start route sent with needs_safety_ack. */
  facts: BriefingFacts;
  /** The start request the main button sent is still running. */
  busy?: boolean;
  /** "I agree. Start the hunt" (or the child button): sends the start request again with the acknowledgement. */
  onAgree: () => void;
  /** "Not now": leaves without starting. */
  onNotNow: () => void;
}

const LINK = "font-semibold text-link underline hover:text-link-dark";

/**
 * The per-hunt safety briefing (plan section 8.2, decisions D4 and D11),
 * shown before the first clue and again on a resume more than 12 hours after
 * the last tap. A full-screen sheet: tapping outside it does nothing, and the
 * only ways on are its two buttons. The start route decides when it shows and
 * which version (adult, teen or child); this only draws it.
 *
 * Adults and teens get an agreement: the sentence right above the main button
 * names that exact button and links to the Terms (plan 8.3). A child cannot
 * agree to a contract, so the child version is a reminder for the child and
 * the grown-up with them.
 */
export function HuntSafetyBriefing({ facts, busy = false, onAgree, onNotNow }: HuntSafetyBriefingProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const child = facts.variant === "child";
  const lines = briefingLines(facts);

  // Start a screen reader at the top of the sheet.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <main
      role="dialog"
      aria-modal="true"
      aria-labelledby="hunt-safety-title"
      className="fixed inset-0 z-[80] flex flex-col items-center overflow-y-auto bg-map-ground px-4 pt-[calc(16px+env(safe-area-inset-top))] pb-[calc(16px+env(safe-area-inset-bottom))] text-ink"
    >
      <div className="my-auto w-full max-w-md rounded-[24px] bg-white p-6 shadow-[0_8px_24px_rgb(28_36_48/0.16)]">
        <div className="mb-3 flex items-start gap-2">
          <ShieldCheck aria-hidden="true" className="mt-1 h-6 w-6 shrink-0 text-juniper" />
          <h1
            id="hunt-safety-title"
            ref={headingRef}
            tabIndex={-1}
            className="font-[family-name:var(--font-display)] text-[26px] font-semibold leading-tight focus:outline-none"
          >
            {child ? BRIEFING_COPY.childTitle : BRIEFING_COPY.adultTitle(facts.hunt_title)}
          </h1>
        </div>

        {child ? (
          <>
            {facts.weather_alerts && facts.weather_alerts.length > 0 && (
              <div className="mb-4 flex items-start gap-2 rounded-2xl bg-[#FFF6E5] p-4 text-base" role="note">
                <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#B54708]" />
                <span>
                  {`Weather advisory for this area: ${facts.weather_alerts.join(", ")}. Check with your grown-up before heading out.`}
                </span>
              </div>
            )}
            <ul className="mb-6 list-disc space-y-2 pl-5 text-base">
              {BRIEFING_COPY.childRules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="mb-4 text-base">{BRIEFING_COPY.intro(facts.stop_count)}</p>

            {lines.length > 0 && (
              <ul className="mb-4 space-y-2 rounded-2xl bg-[#FFF6E5] p-4 text-base" aria-label="About this hunt">
                {lines.map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#B54708]" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            )}

            <ul className="mb-4 list-disc space-y-2 pl-5 text-base">
              {BRIEFING_COPY.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>

            {facts.variant === "teen" && <p className="mb-4 text-base font-semibold">{BRIEFING_COPY.teenParent}</p>}

            <p className="mb-6 text-sm text-themed-muted">
              {BRIEFING_COPY.riskLine} {BRIEFING_COPY.agreeLead}{" "}
              <Link href={TERMS_PATH} className={LINK}>
                {BRIEFING_COPY.termsLinkText}
              </Link>
              , including{" "}
              <Link href={`${TERMS_PATH}${TERMS_SAFETY_ANCHOR}`} className={LINK}>
                {TERMS_SAFETY_SECTION_TITLE}
              </Link>
              .
            </p>
          </>
        )}

        <div className="flex flex-col gap-2">
          <Button size="lg" block onClick={onAgree} disabled={busy} aria-busy={busy || undefined}>
            {child ? BRIEFING_COPY.childButton : BRIEFING_COPY.agreeButton}
          </Button>
          <Button variant="secondary" size="lg" block onClick={onNotNow} disabled={busy}>
            {BRIEFING_COPY.notNow}
          </Button>
        </div>
      </div>
    </main>
  );
}
