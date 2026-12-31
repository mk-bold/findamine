/**
 * Referral reward amounts, shared by the referral service and the social page.
 * Kept free of server imports so client components can show the numbers.
 */

/**
 * One-time bonus to a recruiter when a minion completes their first find.
 * Paid through the same disclosure gate as the ongoing share, so a hidden
 * recruiter forfeits it — which also brings the first forfeit (and the S3
 * notice) forward.
 */
export const RECRUIT_BONUS = 50;

/** One-time points for joining a crew with a referral code. Not gated. */
export const WELCOME_BONUS = 25;

export interface ReferralCopy {
  heading: string;
  invite: string;
  share: string;
  joined: string;
  /** Follows "Recruited by {name}". */
  recruitedBySuffix: string;
  /** Shown when a player is about to hide part of their profile. */
  hideWarning: string;
  /** Follows "...you leave your recruiter's" when withdrawing from the study. */
  withdrawSuffix: string;
}

/** Every line that offers or implies referral points, for either state of the switch. */
export function referralCopy(pointsOn: boolean): ReferralCopy {
  if (!pointsOn) {
    return {
      heading: "Grow your crew",
      invite: "Share your invite link. Friends who join with it become part of your crew.",
      share: "Join my crew on findamine! Sign up with my link.",
      joined: "You joined a crew.",
      recruitedBySuffix: ".",
      hideWarning: "Explorers with visible profiles tend to grow their crew.",
      withdrawSuffix: ".",
    };
  }
  return {
    heading: "Recruit & earn",
    invite: `Share your invite link. Friends who join with it start with ${WELCOME_BONUS} bonus points and become part of your crew. You earn ${RECRUIT_BONUS} points when they finish their first find, plus a share every time they score.`,
    share: `Join my crew on findamine! Sign up with my link and you start with ${WELCOME_BONUS} bonus points.`,
    joined: `You joined a crew: +${WELCOME_BONUS} bonus points added.`,
    recruitedBySuffix: " — score well to reward them.",
    hideWarning: "Explorers with visible profiles tend to grow their crew — and crew activity earns you points.",
    withdrawSuffix: ", so crew points stop in both directions.",
  };
}
