import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/utils/api-auth";
import { getClientIp } from "@/lib/utils/rate-limit";
import { isAppUserAgent } from "@/lib/native/user-agent";
import { logger } from "@/lib/utils/logger";

/**
 * Cloudflare Turnstile: the "are you a person" check on the forms that create
 * an account or send an email to an address the visitor typed (sign-up, resend
 * my confirmation, forgot password, email me a sign-in code).
 *
 * OFF unless both keys are set. With TURNSTILE_SECRET_KEY or
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY missing, nothing here runs: no widget, no
 * call to Cloudflare, and the routes behave exactly as before.
 *
 * Settings (the names match Mark's other sites, which share one widget):
 *   NEXT_PUBLIC_TURNSTILE_SITE_KEY  the widget's public key
 *   TURNSTILE_SECRET_KEY            the widget's secret key (server only)
 *   TURNSTILE_HOSTNAMES             optional. Comma-separated exact hostnames a
 *                                   token may come from. Default: the host of
 *                                   NEXT_PUBLIC_SITE_URL.
 *   TURNSTILE_REPORT_ONLY           optional rollout switch.
 *                                   "all": check and log, never refuse.
 *                                   "app": the same, but only for requests from
 *                                   the phone apps. A user agent is easy to
 *                                   copy, so this is for the days between
 *                                   turning the check on and trying it inside
 *                                   each app on a real phone, not for keeps.
 *
 * Once on, it fails closed: a missing token, a timeout, a network error, a
 * token from another hostname or for another form all count as "not a person".
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_TIMEOUT_MS = 3000;

/** One per form. A token made for one form is refused on the others. */
export type TurnstileAction = "signup" | "resend_confirmation" | "password_reset" | "email_sign_in";

export type TurnstileFailure = "no_token" | "timeout" | "error" | "rejected" | "hostname" | "action";
export type TurnstileResult = { ok: true } | { ok: false; reason: TurnstileFailure };

export type TurnstileReportOnly = "all" | "app" | null;

export interface TurnstileConfig {
  secret: string;
  hostnames: string[];
  reportOnly: TurnstileReportOnly;
}

/** The body field the forms send the token in. */
export const TURNSTILE_TOKEN_FIELD = "turnstile_token";

/** A token of a believable shape. Says nothing about whether it is valid. */
export function looksLikeToken(token: unknown): token is string {
  return typeof token === "string" && token.length >= 10 && token.length <= 2048;
}

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url.trim()).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** The exact hostnames a token may have been issued for. */
export function turnstileHostnames(env: NodeJS.ProcessEnv = process.env): string[] {
  const listed = (env.TURNSTILE_HOSTNAMES ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (listed.length > 0) return listed;
  const site = hostOf(env.NEXT_PUBLIC_SITE_URL);
  return site ? [site] : [];
}

/** The settings when the check is on, or null when it is off. */
export function turnstileConfig(env: NodeJS.ProcessEnv = process.env): TurnstileConfig | null {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  const siteKey = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  // Both or neither. A secret with no site key would ask for a token the forms
  // cannot make; a site key with no secret would show a check nobody verifies.
  if (!secret || !siteKey) return null;
  const mode = env.TURNSTILE_REPORT_ONLY?.trim().toLowerCase();
  return {
    secret,
    hostnames: turnstileHostnames(env),
    reportOnly: mode === "all" || mode === "app" ? mode : null,
  };
}

export function turnstileEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return turnstileConfig(env) !== null;
}

interface SiteverifyResponse {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
  metadata?: { result_with_testing_key?: unknown };
}

/**
 * Ask Cloudflare whether a token is real, then check it was made on one of
 * our hostnames and for this form. Never throws.
 */
export async function verifyTurnstile(
  token: unknown,
  ip: string | null,
  action: TurnstileAction,
  config: TurnstileConfig,
  fetchImpl: typeof fetch = fetch
): Promise<TurnstileResult> {
  if (!looksLikeToken(token)) return { ok: false, reason: "no_token" };

  const body = new URLSearchParams({ secret: config.secret, response: token });
  if (ip && ip !== "unknown") body.set("remoteip", ip);

  let json: SiteverifyResponse;
  try {
    const res = await fetchImpl(VERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, reason: "error" };
    json = (await res.json()) as SiteverifyResponse;
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { ok: false, reason: timedOut ? "timeout" : "error" };
  }

  if (json?.success !== true) return { ok: false, reason: "rejected" };

  // Cloudflare's published test keys pass any token, report the hostname
  // "example.com" and carry no action. They are for a developer's machine and
  // the test suite. A production build never accepts them.
  if (json.metadata?.result_with_testing_key === true) {
    return process.env.NODE_ENV === "production" ? { ok: false, reason: "rejected" } : { ok: true };
  }

  if (typeof json.hostname !== "string" || !config.hostnames.includes(json.hostname.toLowerCase())) {
    return { ok: false, reason: "hostname" };
  }
  if (json.action !== action) return { ok: false, reason: "action" };
  return { ok: true };
}

/** Shown when the check says no. Says what to do next, not why. */
export const TURNSTILE_REFUSED_MESSAGE =
  "We couldn't confirm you're a person. Please wait a moment and try again.";

/** Shown when Cloudflare could not be reached. */
export const TURNSTILE_UNAVAILABLE_MESSAGE =
  "Our security check isn't answering right now. Please try again in a minute.";

/**
 * Call in a route once the form is valid and before it creates anything or
 * sends mail. Returns quietly when the check is off or the visitor passed;
 * throws an ApiError the route's error handling turns into a message.
 */
export async function requireHuman(
  request: NextRequest,
  token: unknown,
  action: TurnstileAction,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const config = turnstileConfig();
  if (!config) return;

  const result = await verifyTurnstile(token, getClientIp(request), action, config, fetchImpl);
  if (result.ok) return;

  const fromApp = isAppUserAgent(request.headers.get("user-agent"));
  const reportOnly = config.reportOnly === "all" || (config.reportOnly === "app" && fromApp);
  // No IP and no token in the log: only what is needed to see which form and
  // which kind of failure.
  logger.warn("turnstile.failed", { action, reason: result.reason, fromApp, reportOnly });
  if (reportOnly) return;

  if (result.reason === "timeout" || result.reason === "error") {
    throw new ApiError(503, TURNSTILE_UNAVAILABLE_MESSAGE);
  }
  throw new ApiError(403, TURNSTILE_REFUSED_MESSAGE);
}
