# Player experience rollout

## Release boundary

The current game ends Friday at midnight (confirm the precise date and time zone before a timed release). Small changes that do not directly affect players may go live during it; hold gameplay-affecting releases until it ends. Prepare and test changes independently. Do not assume a future release has occurred.

## Current-player feedback

- Fix the end-of-hunt prompt so a rating and optional comment create one record, a failed save can be retried, and only a successful save is remembered. Existing duplicate records are not automatically removed; assess their impact before reporting aggregates.
- Expand feedback about enjoyment, individual clues, accessibility, and suggestions. Limit access to feedback and preserve child privacy. Test actual end-to-end submission and reporting before release.
- Prioritize verified fixes that do not change active hunt scoring, timing, routes, research assignments, or participant access.

## Photo safety and parental consent

- Photo moderation currently fails open if the OpenAI service or key is unavailable. A separate local change blocks uploads in that case; do not release it until a working service is configured and the effect on active players is understood. Test errors, malformed responses and recovery.
- Keep child photos local-only until a complete, tested consent and sharing design is in place. A customizable mascot can provide a celebration without a child photo; use reduced motion and avoid collecting likeness data by default.
- Evaluate Kids Web Services consent management, not only parent age verification. Configure required notice and granular purposes; verify provider callbacks server-side, protect against replay, record policy version and permission scope, and enforce permissions at upload and display. Include revocation, removal, audit, and tests for failure or pending consent. Confirm provider terms, access, supported regions and legal review before enabling child sharing.
- Publish a clear privacy and school-data disclosure only after checking each statement against actual collection, processors, retention, access, deletion and school agreements. Do not claim blanket COPPA or FERPA compliance without evidence and appropriate review.

## Discovery journal and learning

- Start with player-authored observations, private drafts and an optional guided reflection. AI may ask clarifying questions and suggest improvements while the player chooses what to accept; preserve authorship and make AI assistance visible.
- Allow organizers to configure the learning rules per hunt. Test that bypass attempts and unavailability do not silently change the selected rules. Avoid claiming an AI prompt alone guarantees independent authorship.
- Consult the current AIEM canonical materials before finalizing learning language and evaluate with teachers and age-appropriate users. Separate game settings from research allocation and safeguards.

## Themes, community and competition

- Build on existing age-band tokens. Make visual preference independent of server-side age and safety permissions; test contrast, accessibility and reduced motion.
- Pilot discovery journals, team roles, opt-in leagues and choose-your-path hunts with clear scoring and safe movement. Keep current game rules stable.
- Extend existing teams, chat and reporting toward persistent clubs and moderated galleries. Define age-specific access, consent, reporting, human review, appeals, abuse prevention and operational capacity before launch; avoid unsolicited adult-to-child messaging. Treat automated moderation as an aid, not a guarantee.
- Add creator and clue reputation only after validating rating integrity, eligibility, moderation and privacy. Prevent fake ratings and expose enough context to interpret rankings.

## Research and rollout evidence

- Any randomized features require a defined research protocol, participant eligibility, assignment logging, access controls, withdrawal handling and applicable institutional review before activation. Keep teachers' and caregivers' longitudinal access limited to authorized relationships and purposes.
- Before each release, run applicable tests and verify actual deployment and player-facing behavior. Track completion, return visits, player-reported enjoyment and feedback quality alongside accessibility, abuse reports and moderation response. Release in small cohorts where appropriate.
