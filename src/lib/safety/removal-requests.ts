import { HOME_REMOVAL_RADIUS_METERS, REMOVAL_RESPONSE_BUSINESS_DAYS, addBusinessDays } from "@/lib/safety/stop-reports";

/**
 * Property-owner removal requests (decision D19, public.removal_requests,
 * migration 093). Anyone can ask, without an account, from /removal-request.
 * We hide the stop from new players within REMOVAL_RESPONSE_BUSINESS_DAYS
 * business days, and remove any stop within HOME_REMOVAL_RADIUS_METERS of a
 * private home on request.
 *
 * The values and limits below match the table's CHECK constraints.
 */

export const REMOVAL_RELATIONSHIPS = ["owner", "manager", "resident", "neighbor", "public_agency", "other"] as const;
export type RemovalRelationship = (typeof REMOVAL_RELATIONSHIPS)[number];

export const REMOVAL_RELATIONSHIP_LABELS: Record<RemovalRelationship, string> = {
  owner: "I own the property",
  manager: "I manage the property",
  resident: "I live there",
  neighbor: "I live nearby",
  public_agency: "I work for a city, school or other public agency",
  other: "Other",
};

export const REMOVAL_REASONS = [
  "private_property",
  "near_home",
  "unsafe",
  "closed_or_restricted",
  "disturbance",
  "other",
] as const;
export type RemovalReason = (typeof REMOVAL_REASONS)[number];

export const REMOVAL_REASON_LABELS: Record<RemovalReason, string> = {
  private_property: "It's on private property",
  near_home: `It's within ${HOME_REMOVAL_RADIUS_METERS} meters of a home`,
  unsafe: "It's unsafe",
  closed_or_restricted: "It's closed or visitors aren't allowed",
  disturbance: "Players are causing a disturbance",
  other: "Something else",
};

export const REMOVAL_LIMITS = {
  name: 200,
  email: 320,
  huntLink: 300,
  place: 400,
  placeDescription: 500,
  details: 2000,
} as const;

/** A simple shape check: something@something.something, no spaces. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function isRemovalRelationship(value: unknown): value is RemovalRelationship {
  return typeof value === "string" && (REMOVAL_RELATIONSHIPS as readonly string[]).includes(value);
}

export function isRemovalReason(value: unknown): value is RemovalReason {
  return typeof value === "string" && (REMOVAL_REASONS as readonly string[]).includes(value);
}

/** The first id in a pasted hunt link (/play/<id>, /browse/<id>) or a bare id. */
export function idFromLink(link: string): string | null {
  const match = link.match(UUID_RE);
  return match ? match[0].toLowerCase() : null;
}

/** When we promise to have hidden the stop by (D19). */
export function removalRespondBy(now: Date = new Date()): Date {
  return addBusinessDays(now, REMOVAL_RESPONSE_BUSINESS_DAYS);
}

export interface RemovalRequestFields {
  requesterName: string;
  requesterEmail: string;
  relationship: RemovalRelationship;
  reason: RemovalReason;
  huntLink: string;
  place: string;
  details: string | null;
}

export type RemovalValidation = { ok: true; value: RemovalRequestFields } | { ok: false; error: string };

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Check a submitted form. Errors are written for the person filling it in. */
export function validateRemovalRequest(body: unknown): RemovalValidation {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const requesterName = text(input.name);
  const requesterEmail = text(input.email);
  const huntLink = text(input.hunt_link);
  const place = text(input.place);
  const details = text(input.details);

  if (!requesterName) return { ok: false, error: "Please tell us your name." };
  if (requesterName.length > REMOVAL_LIMITS.name) return { ok: false, error: "Your name is too long." };
  if (!requesterEmail) return { ok: false, error: "Please give an email address so we can reply." };
  if (requesterEmail.length > REMOVAL_LIMITS.email || !EMAIL_RE.test(requesterEmail)) {
    return { ok: false, error: "That email address doesn't look right." };
  }
  if (!isRemovalRelationship(input.relationship)) {
    return { ok: false, error: "Please choose how you're connected to the place." };
  }
  if (!isRemovalReason(input.reason)) return { ok: false, error: "Please choose a reason." };
  if (!huntLink && !place) {
    return { ok: false, error: "Please give the hunt link, the stop's name or the address of the place." };
  }
  if (huntLink.length > REMOVAL_LIMITS.huntLink) return { ok: false, error: "The hunt link or stop name is too long." };
  if (place.length > REMOVAL_LIMITS.place) return { ok: false, error: "The address or description is too long." };
  if (details.length > REMOVAL_LIMITS.details) {
    return { ok: false, error: `Please keep the details under ${REMOVAL_LIMITS.details.toLocaleString("en-US")} characters.` };
  }

  return {
    ok: true,
    value: {
      requesterName,
      requesterEmail,
      relationship: input.relationship,
      reason: input.reason,
      huntLink,
      place,
      details: details || null,
    },
  };
}

/** The place_description column: the address or description, then the link or stop name. */
export function placeDescription(fields: Pick<RemovalRequestFields, "huntLink" | "place">): string {
  const parts = [fields.place, fields.huntLink ? `Hunt or stop: ${fields.huntLink}` : ""].filter(Boolean);
  return parts.join("\n").slice(0, REMOVAL_LIMITS.placeDescription);
}
