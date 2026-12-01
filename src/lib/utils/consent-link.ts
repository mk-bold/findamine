/** A parental consent link works for 7 days from when the account was set up. */
export const CONSENT_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** True when the link is older than 7 days, or its issue time is missing or unreadable. */
export function isConsentLinkExpired(createdAt: string | null | undefined, now = Date.now()): boolean {
  if (!createdAt) return true;
  const issued = new Date(createdAt).getTime();
  return Number.isNaN(issued) || now - issued > CONSENT_LINK_TTL_MS;
}
