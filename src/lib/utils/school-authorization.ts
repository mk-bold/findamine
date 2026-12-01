/**
 * Teacher-created child accounts rely on the school's authorization rather than
 * a parent's direct consent. The teacher must attest to that before the account
 * is created, and the attestation is kept with the consent record.
 */

export const TEACHER_SCHOOL_ATTESTATION =
  "I am creating this account for school use, my school has authorized it, and the school is responsible for notifying parents";

/** True when this request may create a child account without the school attestation. */
export function hasSchoolAuthorization(
  creatorRole: string,
  accountRole: string,
  body: { school_authorized?: unknown },
): boolean {
  if (creatorRole !== "teacher" || accountRole !== "child") return true;
  return body.school_authorized === true;
}
