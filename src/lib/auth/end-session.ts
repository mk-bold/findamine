import type { SupabaseClient } from "@supabase/supabase-js";
import type { cookies } from "next/headers";
import { logger } from "@/lib/utils/logger";

/** Supabase session cookies, including the numbered chunks of a long one. */
const SESSION_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;

/**
 * End the caller's session, on this device only. The cookies are cleared here
 * too, so a failed call to the auth service still leaves the browser signed
 * out. Route handlers only: a server component can't change cookies.
 */
export async function endSession(
  auth: Pick<SupabaseClient["auth"], "signOut">,
  cookieStore: Awaited<ReturnType<typeof cookies>>
): Promise<void> {
  try {
    await auth.signOut({ scope: "local" });
  } catch (error) {
    logger.error("oauth.sign_out_failed", { error: error instanceof Error ? error.message : String(error) });
  }
  for (const { name } of cookieStore.getAll()) {
    if (SESSION_COOKIE.test(name)) cookieStore.delete(name);
  }
}
