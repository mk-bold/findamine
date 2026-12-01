"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  REMOVAL_LIMITS,
  REMOVAL_REASONS,
  REMOVAL_REASON_LABELS,
  REMOVAL_RELATIONSHIPS,
  REMOVAL_RELATIONSHIP_LABELS,
} from "@/lib/safety/removal-requests";

const fieldClass =
  "mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30";
const labelClass = "block text-[15px] font-semibold text-gray-900";

/** "Thursday, December 3" in the reader's own time zone. */
function readableDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

/** The removal request form. Posts to /api/v1/removal-requests; no sign-in. */
export function RemovalRequestForm() {
  const [state, setState] = useState<"editing" | "sending" | "sent">("editing");
  const [error, setError] = useState<string | null>(null);
  const [respondBy, setRespondBy] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "");
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/v1/removal-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: value("name"),
          email: value("email"),
          relationship: value("relationship"),
          hunt_link: value("hunt_link"),
          place: value("place"),
          reason: value("reason"),
          details: value("details"),
          website: value("website"),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; respond_by?: string };
      if (!res.ok) {
        setError(data.error || "We couldn't send your request. Please try again.");
        setState("editing");
        return;
      }
      setRespondBy(data.respond_by ?? null);
      setState("sent");
    } catch {
      setError("We couldn't send your request. Check your connection and try again.");
      setState("editing");
    }
  }

  if (state === "sent") {
    const by = respondBy ? readableDate(respondBy) : "";
    return (
      <div role="status" className="rounded-2xl border border-green-200 bg-green-50 p-5 text-[15px] text-green-900">
        <p className="font-semibold">Thanks. We got your request.</p>
        <p className="mt-1">
          {by ? `We'll hide the stop from new players by ${by}.` : "We'll hide the stop from new players within 2 business days."}{" "}
          We&apos;ll reply by email.
        </p>
      </div>
    );
  }

  const sending = state === "sending";
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="rr-name" className={labelClass}>
          Your name
        </label>
        <input id="rr-name" name="name" required maxLength={REMOVAL_LIMITS.name} autoComplete="name" className={fieldClass} />
      </div>

      <div>
        <label htmlFor="rr-email" className={labelClass}>
          Your email
        </label>
        <input
          id="rr-email"
          name="email"
          type="email"
          required
          maxLength={REMOVAL_LIMITS.email}
          autoComplete="email"
          className={fieldClass}
        />
      </div>

      <div>
        <label htmlFor="rr-relationship" className={labelClass}>
          How are you connected to the place?
        </label>
        <select id="rr-relationship" name="relationship" required defaultValue="" className={fieldClass}>
          <option value="" disabled>
            Choose one
          </option>
          {REMOVAL_RELATIONSHIPS.map((key) => (
            <option key={key} value={key}>
              {REMOVAL_RELATIONSHIP_LABELS[key]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="rr-hunt-link" className={labelClass}>
          Hunt link or stop name
        </label>
        <input id="rr-hunt-link" name="hunt_link" maxLength={REMOVAL_LIMITS.huntLink} className={fieldClass} />
      </div>

      <div>
        <label htmlFor="rr-place" className={labelClass}>
          Address or description of the place
        </label>
        <input
          id="rr-place"
          name="place"
          maxLength={REMOVAL_LIMITS.place}
          autoComplete="street-address"
          className={fieldClass}
        />
      </div>

      <div>
        <label htmlFor="rr-reason" className={labelClass}>
          Why should we remove it?
        </label>
        <select id="rr-reason" name="reason" required defaultValue="" className={fieldClass}>
          <option value="" disabled>
            Choose one
          </option>
          {REMOVAL_REASONS.map((key) => (
            <option key={key} value={key}>
              {REMOVAL_REASON_LABELS[key]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="rr-details" className={labelClass}>
          Details (optional)
        </label>
        <textarea id="rr-details" name="details" rows={4} maxLength={REMOVAL_LIMITS.details} className={fieldClass} />
      </div>

      {/* Honeypot: hidden from people and screen readers. Bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
        <label htmlFor="rr-website">Website</label>
        <input id="rr-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>

      {error && (
        <p role="alert" className="text-[15px] font-semibold text-[#B42318]">
          {error}
        </p>
      )}

      <Button type="submit" disabled={sending}>
        {sending ? "Sending..." : "Send request"}
      </Button>
    </form>
  );
}
