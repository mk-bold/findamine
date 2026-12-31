/**
 * The release switch for groups: off unless the deployment sets
 * FINDAMINE_GROUPS_ENABLED to exactly "1". While off, every group route and
 * page answers "not found". Checked by the request openers in ./request.ts for
 * the API, and by each page.
 */
export function groupsEnabled(): boolean {
  return process.env.FINDAMINE_GROUPS_ENABLED === "1";
}
