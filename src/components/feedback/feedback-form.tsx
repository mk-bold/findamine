"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { nativePlatform } from "@/lib/native/platform";
import { appVersion } from "@/lib/telemetry/envelope";
import {
  FEEDBACK_LIMITS,
  FEEDBACK_TYPES,
  FEEDBACK_TYPE_LABELS,
  FEEDBACK_TOPICS,
  FEEDBACK_TOPIC_LABELS,
  cleanPath,
  type FeedbackType,
} from "@/lib/feedback/app-feedback";

const fieldClass =
  "mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30";
const labelClass = "block text-[15px] font-semibold text-gray-900";

const PLACEHOLDERS: Record<FeedbackType, string> = {
  broken: "What were you doing, and what went wrong?",
  idea: "What would make a hunt, clue, or Findamine better?",
  question: "What would you like to know?",
  other: "What did you enjoy about a hunt or clue? What could be better?",
};

/** The page before this one, when it was on this site. Path only. */
function referrerPath(): string | null {
  try {
    if (!document.referrer) return null;
    const ref = new URL(document.referrer);
    return ref.origin === window.location.origin ? cleanPath(ref.pathname) : null;
  } catch {
    return null;
  }
}

export interface FeedbackFormProps {
  initialType?: FeedbackType;
  /** The page the person came from (already cleaned to a path). */
  fromPath: string | null;
  /** Show "You can contact me": signed in and never a child (mayOfferContact). */
  offerContact: boolean;
  signedIn: boolean;
}

/**
 * The feedback form. Posts to /api/v1/app-feedback with non-personal context
 * (page path, browser or app, app version); the server adds the user agent
 * and the deployed commit.
 */
export function FeedbackForm({ initialType, fromPath, offerContact, signedIn }: FeedbackFormProps) {
  const [type, setType] = useState<FeedbackType>(initialType ?? "broken");
  const [state, setState] = useState<"editing" | "sending" | "sent">("editing");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const message = String(form.get("message") ?? "").trim();
    if (!message) {
      setError("Please tell us a little about it.");
      return;
    }
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/v1/app-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          message,
          topics: form.getAll("topics"),
          is_safety: form.get("is_safety") === "on",
          contact_ok: offerContact && form.get("contact_ok") === "on",
          path: fromPath ?? referrerPath(),
          platform: nativePlatform(),
          app_version: await appVersion(),
          website: String(form.get("website") ?? ""),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "We couldn't send that. Please try again.");
        setState("editing");
        return;
      }
      setState("sent");
    } catch {
      setError("We couldn't send that. Check your connection and try again.");
      setState("editing");
    }
  }

  if (state === "sent") {
    return (
      <div role="status" className="rounded-2xl border border-green-200 bg-green-50 p-5 text-[15px] text-green-900">
        <p className="font-semibold">Thanks! We got it.</p>
        <p className="mt-1">Your feedback helps us make Findamine better.</p>
        <div className="mt-3 flex flex-wrap gap-4">
          <button type="button" className="font-semibold text-brand hover:underline" onClick={() => setState("editing")}>
            Send more
          </button>
          <Link href={signedIn ? "/dashboard" : "/"} className="font-semibold text-brand hover:underline">
            {signedIn ? "Back to Home" : "Go home"}
          </Link>
        </div>
      </div>
    );
  }

  const sending = state === "sending";
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <fieldset>
        <legend className={labelClass}>What is it?</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {FEEDBACK_TYPES.map((key) => (
            <label
              key={key}
              className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 text-[15px] ${
                type === key ? "border-brand bg-brand/5 font-semibold text-gray-900" : "border-gray-300 text-gray-700"
              }`}
            >
              <input
                type="radio"
                name="type"
                value={key}
                checked={type === key}
                onChange={() => setType(key)}
                className="h-4 w-4 accent-brand"
              />
              {FEEDBACK_TYPE_LABELS[key]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={labelClass}>What is your feedback about? <span className="font-normal">(optional)</span></legend>
        <p className="mt-1 text-sm text-gray-600">Choose any that apply.</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {FEEDBACK_TOPICS.map((topic) => (
            <label key={topic} className="flex min-h-11 items-center gap-2 text-[15px] text-gray-800">
              <input type="checkbox" name="topics" value={topic} className="h-5 w-5 accent-brand" />
              {FEEDBACK_TOPIC_LABELS[topic]}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="fb-message" className={labelClass}>
          Tell us more
        </label>
        <textarea
          id="fb-message"
          name="message"
          rows={5}
          required
          maxLength={FEEDBACK_LIMITS.message}
          placeholder={PLACEHOLDERS[type]}
          className={fieldClass}
        />
        <p className="mt-1 text-sm text-gray-500">Please don&apos;t put your address or phone number here.</p>
      </div>

      <label className="flex items-start gap-3 text-[15px] text-gray-800">
        <input type="checkbox" name="is_safety" className="mt-1 h-5 w-5 accent-brand" />
        <span>This is about safety</span>
      </label>

      {offerContact && (
        <label className="flex items-start gap-3 text-[15px] text-gray-800">
          <input type="checkbox" name="contact_ok" className="mt-1 h-5 w-5 accent-brand" />
          <span>You can contact me about this at my account email.</span>
        </label>
      )}

      {/* Honeypot: hidden from people and screen readers. Bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
        <label htmlFor="fb-website">Website</label>
        <input id="fb-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>

      <p className="text-sm text-gray-500">
        We also save which page you were on and what device you used, so we can find the problem.
      </p>

      {error && (
        <p role="alert" className="text-[15px] font-semibold text-[#B42318]">
          {error}
        </p>
      )}

      <Button type="submit" disabled={sending}>
        {sending ? "Sending..." : "Send feedback"}
      </Button>
    </form>
  );
}
