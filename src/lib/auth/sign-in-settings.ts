/**
 * "Ways to sign in" in Settings: the switch that turns it on and the rule for
 * whose password it may change.
 *
 * No server imports, so a test can read it without a request.
 */

/**
 * Off unless FINDAMINE_SIGNIN_SETTINGS_ENABLED is exactly "1". With it off the
 * Settings page shows nothing new and the two routes answer 404, so merging
 * the code changes nothing until the setting is added.
 *
 * Read at call time, not at import time: a changed setting takes effect on the
 * next request, and a test can flip it.
 */
export function signInSettingsEnabled(): boolean {
  return process.env.FINDAMINE_SIGNIN_SETTINGS_ENABLED === "1";
}

/**
 * Signing in with an emailed code or link. Off unless
 * FINDAMINE_EMAIL_SIGNIN_ENABLED is exactly "1". With it off the sign-in page
 * shows nothing new and the route that sends the email answers 404.
 *
 * Turning it off stops new emails. A code or link already sent keeps working
 * until it runs out.
 */
export function emailSignInEnabled(): boolean {
  return process.env.FINDAMINE_EMAIL_SIGNIN_ENABLED === "1";
}

/**
 * Authenticator app (TOTP) second factor. Off unless FINDAMINE_TOTP_ENABLED
 * is exactly "1". With it off, Settings shows nothing new and no TOTP gate
 * runs.
 */
export function totpEnabled(): boolean {
  return process.env.FINDAMINE_TOTP_ENABLED === "1";
}

/**
 * Creating a NEW account with Google, Apple, Facebook or LinkedIn. Off unless
 * FINDAMINE_SOCIAL_SIGNUP_ENABLED is exactly "1". With it off the sign-up page
 * offers email only, and the sign-in callback turns away anyone who has no
 * Findamine account yet. With it on, a new person answers the sign-up
 * questions on /finish-signup before they have an account. People who already have an account keep signing in
 * with their provider either way.
 */
export function socialSignUpEnabled(): boolean {
  return process.env.FINDAMINE_SOCIAL_SIGNUP_ENABLED === "1";
}

/**
 * Who may enroll an authenticator app: everyone except a child. A child's
 * account is managed by a parent or teacher.
 */
export function mayUseTotp(role: string): boolean {
  return !passwordIsAdultManaged(role);
}

/**
 * Who may sign in with an emailed code: everyone except a child. A child's
 * account is looked after by a parent or teacher and signs in with a password
 * only.
 */
export function mayUseEmailSignIn(role: string): boolean {
  return !passwordIsAdultManaged(role);
}

/**
 * A child's password belongs to the parent or teacher who made the account.
 * The child cannot change it here. A teen or adult changes their own.
 */
export function passwordIsAdultManaged(role: string): boolean {
  return role === "child";
}

export const ADULT_MANAGED_PASSWORD_MESSAGE =
  "A parent or teacher looks after the password for this account.";

/** The two routes read the session cookie. A token-only caller is turned away. */
export const COOKIE_SESSION_ONLY_MESSAGE = "Use Settings on the website or in the app for this.";

export const WRONG_CURRENT_PASSWORD_MESSAGE = "That isn't your current password.";
export const SAME_PASSWORD_MESSAGE = "Your new password must be different from your current one.";
export const WEAK_PASSWORD_MESSAGE =
  "That password is too easy to guess. Try a longer one with a mix of letters and numbers.";
