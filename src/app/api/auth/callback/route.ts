import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { endSession } from "@/lib/auth/end-session";
import { finishSignupPath } from "@/lib/auth/signup-completion";
import { safeNextPath } from "@/lib/services/auth-emails";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import {
  discardUnusedSocialSignIn,
  promoteOwner,
  resolveSocialSignIn,
  type SocialSignIn,
} from "@/lib/services/oauth-profile";
import { logger } from "@/lib/utils/logger";

/** What /login is told when a sign-in has no account and can't start one. */
const NO_ACCOUNT_ERRORS: Partial<Record<SocialSignIn["status"], string>> = {
  signup_closed: "social_signup_closed",
  email_unverified: "social_email_unverified",
  email_in_use: "social_email_in_use",
};

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"), "/dashboard");

  if (code) {
    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          },
        },
      }
    );

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data?.user) {
      const service = await createSupabaseServiceClient();
      let status: SocialSignIn["status"] | "failed" = "failed";
      try {
        const signIn = await resolveSocialSignIn(service, data.user);
        if (signIn.status === "ready") await promoteOwner(service, data.user, signIn.id);
        status = signIn.status;
      } catch (err) {
        logger.error("oauth.callback_failed", { error: err instanceof Error ? err.message : String(err) });
      }
      if (status === "ready") return NextResponse.redirect(`${origin}${next}`);
      if (status === "new" || status === "incomplete") {
        return NextResponse.redirect(`${origin}${finishSignupPath(next)}`);
      }

      // No usable account: nobody stays signed in.
      await endSession(supabase.auth, cookieStore);
      const loginError = status === "failed" ? undefined : NO_ACCOUNT_ERRORS[status];
      if (!loginError) return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);

      if (!(await discardUnusedSocialSignIn(service, data.user.id))) {
        logger.error("oauth.unused_sign_in_kept", { authUserId: data.user.id });
      }
      const query = new URLSearchParams({ error: loginError });
      if (searchParams.get("next")) query.set("next", next);
      return NextResponse.redirect(`${origin}/login?${query.toString()}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
