import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { endSession } from "@/lib/auth/end-session";
import { completeSignup } from "@/lib/services/complete-signup";
import { discardUnusedSocialSignIn, promoteOwner, resolveSocialSignIn } from "@/lib/services/oauth-profile";
import { readSignupDetails, startNewAccount, type SignupDetails } from "@/lib/services/signup";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError } from "@/lib/utils/api-auth";
import { botGuard } from "@/lib/utils/bot-guard";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { authLimiter, registerIpLimiter } from "@/lib/utils/rate-limit";
import { UNDER_13_REFUSAL } from "@/lib/utils/registration";
import { withLogging } from "@/lib/utils/with-logging";

/**
 * Finish an account started with Google, Apple, Facebook or LinkedIn: the
 * same age, role, name and agreement rules as POST /api/v1/auth/register, for
 * someone who is signed in but has no usable account yet. Reads the session
 * cookie only. The account's id and email come from the session, never from
 * the request body.
 */
export const POST = withLogging("POST /api/v1/auth/complete-signup", async (request: NextRequest) => {
  const blocked = await botGuard(request);
  if (blocked) return blocked;
  assertTrustedOrigin(request);
  await registerIpLimiter.check(request);

  const session = await createSupabaseServerClient();
  const { data } = await session.auth.getUser();
  if (!data.user) throw new ApiError(401, "Please sign in again to finish setting up your account.");
  await authLimiter.check(request, data.user.id);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") throw new ApiError(400, "Please fill in the form and try again.");

  const supabase = await createSupabaseServiceClient();
  const signIn = await resolveSocialSignIn(supabase, data.user);
  // A repeat of a submit that already worked.
  if (signIn.status === "ready") return Response.json({ ok: true });
  if (signIn.status !== "new" && signIn.status !== "incomplete") {
    throw new ApiError(403, "We can't create an account with that sign-in. Please sign up with your email.");
  }

  let details: SignupDetails;
  try {
    details = readSignupDetails(body, request.headers.get("user-agent"));
    if (!details.displayName) throw new ApiError(400, "Please enter a player name");
  } catch (err) {
    // The email form refuses someone under 13 before it stores anything. Here
    // the sign-in itself already holds their email, so it goes too.
    if (signIn.status === "new" && err instanceof ApiError && err.message === UNDER_13_REFUSAL) {
      await endSession(session.auth, await cookies());
      await discardUnusedSocialSignIn(supabase, data.user.id);
    }
    throw err;
  }

  const account = await completeSignup(supabase, data.user.id, signIn, details);
  const referralApplied = await startNewAccount(supabase, account.id, account.role, body.referral_code);
  if (account.role !== "teen") await promoteOwner(supabase, data.user, account.id);
  return Response.json({ ok: true, ...(referralApplied === undefined ? {} : { referral_applied: referralApplied }) });
});

/**
 * "Cancel sign-up": sign out and remove a sign-in that never became an
 * account. If it has an account by now (finished in another tab), only the
 * session ends.
 */
export const DELETE = withLogging("DELETE /api/v1/auth/complete-signup", async (request: NextRequest) => {
  assertTrustedOrigin(request);
  await registerIpLimiter.check(request);
  const session = await createSupabaseServerClient();
  const { data } = await session.auth.getUser();
  await endSession(session.auth, await cookies());
  if (data.user) await discardUnusedSocialSignIn(await createSupabaseServiceClient(), data.user.id);
  return Response.json({ ok: true });
});
