import { safeNextPath } from "@/lib/utils/safe-next-path";

/**
 * Whether an account still has to finish signing up.
 *
 * An account started with a social provider carries `oauth_provider` in
 * users.metadata. It is finished once `signup_completed_at` is there too: the
 * server writes that last, after the age, role and agreement answers and their
 * legal records are stored. An account made by email, or by a parent or
 * teacher, has neither key, and linking a provider to one later adds neither.
 *
 * Both keys are server-owned: the profile route ignores them in a client's
 * metadata, and the database refuses direct metadata writes.
 *
 * Enforced in loadUserRowWithBand (src/lib/auth/viewer.ts), which every API
 * route and page viewer goes through, and in src/proxy.ts for page requests.
 * Pure: no server imports, so the proxy can use it.
 */
export const SOCIAL_PROVIDER_KEY = "oauth_provider";
export const SIGNUP_COMPLETED_KEY = "signup_completed_at";

export function needsSignupCompletion(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object") return false;
  const meta = metadata as Record<string, unknown>;
  return Boolean(meta[SOCIAL_PROVIDER_KEY]) && !meta[SIGNUP_COMPLETED_KEY];
}

export const FINISH_SIGNUP_PATH = "/finish-signup";

function isFinishSignupPath(path: string): boolean {
  return path === FINISH_SIGNUP_PATH || path.startsWith(`${FINISH_SIGNUP_PATH}?`);
}

/**
 * The "Finish setting up your account" page, keeping where the person was
 * going and any invite code. A `next` that already is that page is kept as is.
 */
export function finishSignupPath(next?: string | null, referralCode?: string | null): string {
  const safeNext = safeNextPath(next, "");
  if (isFinishSignupPath(safeNext)) return safeNext;
  const query = new URLSearchParams();
  if (safeNext) query.set("next", safeNext);
  if (referralCode) query.set("ref", referralCode);
  return query.size > 0 ? `${FINISH_SIGNUP_PATH}?${query.toString()}` : FINISH_SIGNUP_PATH;
}
