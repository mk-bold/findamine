/**
 * The one rule for a password someone is choosing now: at sign-up, on the
 * reset page, when a parent or teacher sets one for a child, and when it is
 * changed in Settings.
 *
 * It is never applied at sign-in. An account made when the minimum was 8
 * keeps working with the password it has.
 *
 * No server imports: the forms use the same constant as the routes.
 */

export const PASSWORD_MIN_LENGTH = 10;

export const PASSWORD_TOO_SHORT_MESSAGE = `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;

/** Placeholder and helper text for a "choose a password" box. */
export const PASSWORD_LENGTH_HINT = `At least ${PASSWORD_MIN_LENGTH} characters`;

/** True for a string long enough to be chosen as a new password. */
export function isLongEnoughPassword(password: unknown): password is string {
  return typeof password === "string" && password.length >= PASSWORD_MIN_LENGTH;
}
