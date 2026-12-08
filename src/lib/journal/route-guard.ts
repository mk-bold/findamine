import type { NextRequest } from "next/server";
import { ApiError, getAuthUser, type ApiAuthUser } from "@/lib/utils/api-auth";
import { isJournalEnabled, isMissingJournalTable, mayKeepJournal } from "./entry";
import { internalError } from "@/lib/utils/internal-error";

/**
 * Every journal route starts here. With the release flag off the routes
 * answer 404, as if they did not exist. getAuthUser already refuses deleted,
 * suspended, banned, inactive and consent-pending accounts.
 */
export async function requireJournalUser(request: NextRequest): Promise<ApiAuthUser> {
  if (!isJournalEnabled()) throw new ApiError(404, "Not found");
  const user = await getAuthUser(request);
  if (!user) throw new ApiError(401, "Please sign in to use your journal.");
  if (!mayKeepJournal(user.role)) {
    throw new ApiError(403, "The journal is not available for this account yet.");
  }
  return user;
}

/** A database failure, without the database's own words. */
export function journalDbError(context: string, error: { code?: string; message?: string } | null): ApiError {
  if (isMissingJournalTable(error)) {
    return new ApiError(503, "The journal is not ready yet. Please try again later.");
  }
  return internalError(context, error, "Your journal could not be reached. Please try again.");
}

/** Journal text is private: never cache a response that carries it. */
export const NO_STORE = { "Cache-Control": "private, no-store" } as const;
