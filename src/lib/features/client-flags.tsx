"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Release flags the server decided for this request, for client components
 * that only need to know whether to show an entry point or an offer. They
 * change what is shown and nothing else: every route and API behind a flag checks the flag itself.
 */
export interface ClientFlags {
  /** The discovery journal (FINDAMINE_JOURNAL_ENABLED). */
  journal: boolean;
  /** Referral points are paid, so screens may offer them (FINDAMINE_REFERRAL_POINTS_ENABLED). */
  referralPoints: boolean;
}

const OFF: ClientFlags = { journal: false, referralPoints: false };

const ClientFlagsContext = createContext<ClientFlags>(OFF);

export function ClientFlagsProvider({ flags, children }: { flags: ClientFlags; children: ReactNode }) {
  return <ClientFlagsContext.Provider value={flags}>{children}</ClientFlagsContext.Provider>;
}

/** Everything is off outside a provider, so a missing provider hides features. */
export function useClientFlags(): ClientFlags {
  return useContext(ClientFlagsContext);
}
