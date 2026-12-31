/**
 * The new hunt builder: a place-first start screen and one workspace for the
 * stop list, the map and the stop editor.
 *
 * Off unless FINDAMINE_HUNT_WORKSPACE_ENABLED is exactly "1". With it off the
 * pages don't exist, the reorder route answers 404 and the old builder is the
 * only one.
 */
export function huntWorkspaceEnabled(): boolean {
  return process.env.FINDAMINE_HUNT_WORKSPACE_ENABLED === "1";
}
