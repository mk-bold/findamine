"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Release flags the server decided for this request, for client components
 * that only need to know whether to show an entry point. They hide links and
 * nothing else: every route and API behind a flag checks the flag itself.
 */
export interface ClientFlags {
  /** The discovery journal (FINDAMINE_JOURNAL_ENABLED). */
  journal: boolean;
  /** Groups: released (FINDAMINE_GROUPS_ENABLED) and this account is an adult's. */
  groups: boolean;
  /** Weekly boards inside groups (FINDAMINE_WEEKLY_BOARDS_ENABLED), for accounts that have groups. */
  weeklyBoards: boolean;
  /** The new hunt builder, for this viewer (canUseHuntWorkspace). */
  huntWorkspace: boolean;
}

const OFF: ClientFlags = { journal: false, groups: false, weeklyBoards: false, huntWorkspace: false };

const ClientFlagsContext = createContext<ClientFlags>(OFF);

export function ClientFlagsProvider({ flags, children }: { flags: ClientFlags; children: ReactNode }) {
  return <ClientFlagsContext.Provider value={flags}>{children}</ClientFlagsContext.Provider>;
}

/** Everything is off outside a provider, so a missing provider hides features. */
export function useClientFlags(): ClientFlags {
  return useContext(ClientFlagsContext);
}
