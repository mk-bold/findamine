"use client";

import { useState, useSyncExternalStore } from "react";
import { ThumbsDown, ThumbsUp, X } from "lucide-react";
import { nativePlatform } from "@/lib/native/platform";
import { appVersion } from "@/lib/telemetry/envelope";
import { FEEDBACK_LIMITS } from "@/lib/feedback/app-feedback";

/** Remembered per hunt on this device, so the prompt never nags twice. */
export function ratingStorageKey(huntId: string): string {
  return `fm.huntRating.${huntId}`;
}

function remembered(huntId: string): boolean {
  try {
    return window.localStorage.getItem(ratingStorageKey(huntId)) !== null;
  } catch {
    return false;
  }
}

function remember(huntId: string, value: string): void {
  try {
    window.localStorage.setItem(ratingStorageKey(huntId), value);
  } catch {
    // Private mode or storage off: the prompt may show again. That's fine.
  }
}

/** localStorage has no change event for this tab; nothing to subscribe to. */
const noSubscription = () => () => {};

type Stage = "ask" | "comment" | "sending" | "thanks" | "error" | "hidden";

async function sendRating(huntId: string, rating: 1 | -1, message?: string): Promise<boolean> {
  try {
    const res = await fetch("/api/v1/app-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "hunt_rating",
        hunt_id: huntId,
        rating,
        message: message || undefined,
        path: window.location.pathname,
        platform: nativePlatform(),
        app_version: await appVersion(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * "How was this hunt?" on the hunt-complete screen: thumbs up or down, then
 * an optional comment. Inline, never a modal: one tap on X hides it, and
 * ignoring it costs nothing. Shown once per hunt on this device.
 */
export function HuntRatingPrompt({ huntId }: { huntId: string }) {
  // The server render counts as "seen before", so it renders nothing and the
  // prompt appears after hydration only on a device that hasn't answered.
  const seenBefore = useSyncExternalStore(noSubscription, () => remembered(huntId), () => true);
  const [stage, setStage] = useState<Stage>("ask");
  const [rating, setRating] = useState<1 | -1 | null>(null);
  const [comment, setComment] = useState("");

  if (stage === "hidden" || (seenBefore && stage === "ask" && rating === null)) return null;

  const dismiss = () => {
    if (rating === null) remember(huntId, "dismissed");
    setStage("hidden");
  };

  function rate(value: 1 | -1) {
    setRating(value);
    setStage("comment");
  }

  async function sendComment(includeComment = true) {
    if (rating === null || stage === "sending") return;
    setStage("sending");
    const ok = await sendRating(huntId, rating, includeComment ? comment.trim() : undefined);
    if (ok) remember(huntId, String(rating));
    setStage(ok ? "thanks" : "error");
  }

  const thumb =
    "flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60";

  return (
    <section aria-label="Rate this hunt" className="relative mt-6 w-full rounded-[20px] bg-white/10 px-4 py-4 text-center">
      <button
        type="button"
        onClick={dismiss}
        aria-label="Close"
        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-[#D6EFE0] hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>

      {(stage === "ask" || stage === "sending") && rating === null && (
        <>
          <p className="text-lg font-semibold">How was this hunt?</p>
          <div className="mt-3 flex justify-center gap-6">
            <button type="button" className={thumb} onClick={() => rate(1)} disabled={stage === "sending"} aria-label="I liked it">
              <ThumbsUp className="h-7 w-7" aria-hidden="true" />
            </button>
            <button type="button" className={thumb} onClick={() => rate(-1)} disabled={stage === "sending"} aria-label="I didn't like it">
              <ThumbsDown className="h-7 w-7" aria-hidden="true" />
            </button>
          </div>
        </>
      )}

      {(stage === "comment" || (stage === "sending" && rating !== null)) && (
        <div className="text-left">
          <label htmlFor="hunt-rating-comment" className="block pr-10 text-base font-semibold">
            {rating === 1 ? "Glad you liked it! Anything to add?" : "Thanks for telling us. What could be better?"}
          </label>
          <textarea
            id="hunt-rating-comment"
            rows={2}
            maxLength={FEEDBACK_LIMITS.ratingComment}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Optional"
            className="mt-2 block w-full rounded-xl border border-white/30 bg-white/10 px-3 py-2 text-base text-white placeholder:text-white/60 focus:outline-none focus:ring-2 focus:ring-white"
          />
          <div className="mt-2 flex justify-end gap-3">
              <button type="button" onClick={() => sendComment(false)} disabled={stage === "sending"} className="min-h-11 rounded-xl px-3 text-base font-semibold text-[#D6EFE0] hover:underline">
              Skip
            </button>
            <button
              type="button"
              onClick={() => sendComment()}
              disabled={stage === "sending"}
              className="min-h-11 rounded-xl bg-white px-4 text-base font-semibold text-juniper-deep disabled:opacity-60"
            >
              {stage === "sending" ? "Sending..." : "Send"}
            </button>
          </div>
        </div>
      )}

      {stage === "thanks" && (
        <p role="status" className="text-base font-semibold">
          Thanks! That helps us make better hunts.
        </p>
      )}

      {stage === "error" && (
        <div role="status" className="text-base">
          <p>We couldn&apos;t save that right now. Please try again.</p>
          <button type="button" onClick={() => setStage("comment")} className="mt-2 min-h-11 rounded-xl px-3 font-semibold text-[#D6EFE0] underline">Try again</button>
        </div>
      )}
    </section>
  );
}
