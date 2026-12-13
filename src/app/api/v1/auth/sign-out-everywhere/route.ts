import { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { authLimiter } from "@/lib/utils/rate-limit";
import { withLogging } from "@/lib/utils/with-logging";
import { logger } from "@/lib/utils/logger";
import { COOKIE_SESSION_ONLY_MESSAGE, signInSettingsEnabled } from "@/lib/auth/sign-in-settings";

const FAILED_MESSAGE = "We couldn't sign you out everywhere. Check your connection and try again.";

/**
 * End every session this account has, on every device, this one included.
 *
 * What "signed out" means on the other devices: their sessions are gone at
 * once, so none of them can get a new access token. One that already holds an
 * access token can keep using it until it runs out (an hour at most on this
 * project), because the app checks those tokens without asking the auth
 * server each time. The Settings page says so.
 *
 * Open to every signed-in account, children too: it only takes access away.
 * The session is checked with the auth server, and the account's status is
 * not looked at, so a suspended account can still close its sessions.
 */
export const POST = withLogging("POST /api/v1/auth/sign-out-everywhere", async (request: NextRequest) => {
  if (!signInSettingsEnabled()) throw new ApiError(404, "Not found");
  assertTrustedOrigin(request);
  if (request.headers.has("authorization")) throw new ApiError(400, COOKIE_SESSION_ONLY_MESSAGE);

  const supabase = await createSupabaseServerClient();
  const { data: session } = await supabase.auth.getUser();
  if (!session.user) throw new ApiError(401, "Not authenticated");

  await authLimiter.check(request, session.user.id);

  const { error } = await supabase.auth.signOut({ scope: "global" });
  if (error) {
    logger.warn("auth.sign_out_everywhere.failed", { code: error.code ?? null, status: error.status ?? null });
    throw new ApiError(503, FAILED_MESSAGE);
  }

  logger.info("auth.sign_out_everywhere.done", { authUserId: session.user.id });
  return Response.json({ signed_out: true });
});
