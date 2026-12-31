/**
 * Who gets the new hunt builder: a place-first start screen and one workspace
 * for the stop list, the map and the stop editor.
 *
 * Everyone who can build hunts, once FINDAMINE_HUNT_WORKSPACE_ENABLED is
 * exactly "1". Until then only admins, so it can be tried on the live site;
 * for anyone else the pages don't exist and the reorder route answers 404.
 *
 * Every page and route asks this one function. Pass the account loaded on the
 * server (getViewerRow or getAuthUser), never anything the browser sent. It
 * says nothing about building access or ownership, which are checked as well.
 */
export function canUseHuntWorkspace(user: { role: string } | null | undefined): boolean {
  if (!user) return false;
  return huntWorkspaceReleased() || user.role === "admin";
}

/** Whether the new builder is what people get by default, rather than something an admin opens. */
export function huntWorkspaceReleased(): boolean {
  return process.env.FINDAMINE_HUNT_WORKSPACE_ENABLED === "1";
}
