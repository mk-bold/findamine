/**
 * Pure rules for the agreements a signed-in person may be asked for, shared by
 * the client components (terms-update-gate, creator-agreement) and the server
 * routes (POST /api/v1/legal/accept, POST /api/v1/hunts). No server imports,
 * so it is safe in client code.
 */
import { versionAtLeast } from "@/lib/legal/records";
import { mayHoldBuilderAccess } from "@/lib/hunts/builder-rules";
import { CREATOR_AGREEMENT_VERSION } from "@/lib/constants/legal";

/**
 * Documents a signed-in person can accept through POST /api/v1/legal/accept.
 * "terms" records the Terms of Use and the Privacy Policy together.
 * child_supervision is recorded only by register-child, never here.
 */
export const ACCEPTABLE_DOCUMENTS = ["terms", "creator_agreement"] as const;
export type AcceptableDocument = (typeof ACCEPTABLE_DOCUMENTS)[number];

export function isAcceptableDocument(value: unknown): value is AcceptableDocument {
  return typeof value === "string" && (ACCEPTABLE_DOCUMENTS as readonly string[]).includes(value);
}

/**
 * Whether the re-acceptance sheet (decision D3) applies to this role at all.
 * Off while no re-acceptance is required. Children never see it: the parent
 * or teacher who created the account accepts for them.
 */
export function termsGateApplies(role: string | null | undefined, requiredVersion: string | null): boolean {
  return typeof requiredVersion === "string" && requiredVersion.length > 0 && !!role && role !== "child";
}

/** Whether this person must accept the terms again before going on. */
export function needsTermsReaccept(input: {
  role: string | null | undefined;
  requiredVersion: string | null;
  latestTermsVersion: string | null | undefined;
}): boolean {
  if (!termsGateApplies(input.role, input.requiredVersion)) return false;
  return !versionAtLeast(input.latestTermsVersion, input.requiredVersion as string);
}

/** Staff roles that never need the creator agreement. */
export const CREATOR_AGREEMENT_EXEMPT_ROLES = ["admin", "researcher"] as const;

/**
 * Whether this role can hold hunt building access, and so may owe the creator
 * agreement. Whether the person has access is a separate, live check
 * (lib/hunts/builder-access.ts).
 */
export function canCreateHunts(role: string | null | undefined): boolean {
  return mayHoldBuilderAccess(role);
}

export function isCreatorAgreementExempt(role: string | null | undefined): boolean {
  return !!role && (CREATOR_AGREEMENT_EXEMPT_ROLES as readonly string[]).includes(role);
}

/**
 * Whether this person must accept the creator agreement (plan 7.1) before
 * creating a hunt: a role that can build hunts, with no acceptance at the current version.
 */
export function needsCreatorAgreement(
  role: string | null | undefined,
  latestVersion: string | null | undefined,
  requiredVersion: string = CREATOR_AGREEMENT_VERSION
): boolean {
  if (!canCreateHunts(role) || isCreatorAgreementExempt(role)) return false;
  return !versionAtLeast(latestVersion, requiredVersion);
}

/** Machine-readable code POST /api/v1/hunts returns (409) when the agreement is missing. */
export const NEEDS_CREATOR_AGREEMENT_CODE = "needs_creator_agreement";

/**
 * The creator rules in short (proposed terms section 6). Shown on the
 * one-time creator agreement. Bump CREATOR_AGREEMENT_VERSION when they change.
 */
export const CREATOR_AGREEMENT_POINTS: readonly string[] = [
  "Every stop is in a place open to the public when your hunt runs, or you have the owner's permission.",
  "You have been to every stop, or know each place first-hand, and you checked it recently.",
  "No stop asks players to climb, go into water, cross a road away from a crosswalk, enter a private or closed area, or break any law or rule.",
  "You add safety notes and hazard flags where the guidelines call for them. You mark a hunt \"daylight only\" when any stop is unsafe in the dark.",
  "You read and fix everything FindBot or any other tool writes for your hunt. You are responsible for it as if you wrote it.",
  "You fix or unpublish your hunt quickly if a stop becomes unsafe or closed, or if a property owner asks you to move it.",
  "Our review does not make a stop safe or legal. Reviewers read your hunt and look at your map pins. They do not visit your stops.",
];
