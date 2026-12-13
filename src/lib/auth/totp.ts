/**
 * Pure helpers for authenticator-app (TOTP) sign-in and setup.
 * Kept free of browser/server imports so unit tests can import directly.
 */

export const TOTP_CODE_LENGTH = 6;

export const LOST_PHONE_WARNING =
  "Save this carefully: Findamine doesn't have backup codes. If you lose your phone, an admin will need to verify who you are and remove the authenticator app for you.";

/** Strip anything except digits and cap at 6 characters. */
export function cleanTotpCode(value: string): string {
  return value.replace(/\D+/g, "").slice(0, TOTP_CODE_LENGTH);
}

/** Plain-language message for a failed TOTP enroll, challenge, or unenroll. */
export function describeTotpError(err: { message?: string; code?: string; status?: number } | null | undefined): string {
  if (!err) return "Something went wrong. Please try again.";
  const msg = (err.message ?? "").toLowerCase();
  const code = (err.code ?? "").toLowerCase();
  if (code === "mfa_verification_failed" || msg.includes("invalid totp") || msg.includes("invalid code") || msg.includes("otp_expired")) {
    return "That code didn't match. Check your authenticator app and try the latest 6-digit code.";
  }
  if (code === "mfa_factor_name_conflict" || msg.includes("already exists")) {
    return "An authenticator app is already set up on this account.";
  }
  if (code === "insufficient_aal" || msg.includes("aal2")) {
    return "Please sign in with your authenticator app before changing this setting.";
  }
  if (err.status === 429 || msg.includes("rate limit") || msg.includes("too many")) {
    return "Too many tries. Wait a minute and try again.";
  }
  return "We couldn't verify that code. Please try again.";
}
