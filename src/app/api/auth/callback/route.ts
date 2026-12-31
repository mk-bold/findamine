import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { safeNextPath } from "@/lib/services/auth-emails";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import {
  discardUnusedSocialSignIn,
  ensureOAuthUserProfile,
  type OAuthProfileResult,
} from "@/lib/services/oauth-profile";
import { logger } from "@/lib/utils/logger";

/** Supabase session cookies, including the numbered chunks of a long one. */
const SESSION_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;

type SessionClient = ReturnType<typeof createServerClient>;
type CookieStore = Awaited<ReturnType<typeof cookies>>;

/**
 * End the session this callback just started, on this device only. The cookies
 * are cleared here too, so a failed call to the auth service still leaves the
 * browser signed out.
 */
async function endSession(supabase: SessionClient, cookieStore: CookieStore): Promise<void> {
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch (error) {
    logger.error("oauth.sign_out_failed", { error: error instanceof Error ? error.message : String(error) });
  }
  for (const { name } of cookieStore.getAll()) {
    if (SESSION_COOKIE.test(name)) cookieStore.delete(name);
  }
}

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
      let result: OAuthProfileResult | null = null;
      try {
        result = await ensureOAuthUserProfile(service, data.user);
      } catch (err) {
        logger.error("oauth.callback_failed", { error: err instanceof Error ? err.message : String(err) });
      }
      if (result?.status === "ready") return NextResponse.redirect(`${origin}${next}`);

      // No usable account: nobody stays signed in.
      await endSession(supabase, cookieStore);
      if (result?.status !== "signup_closed") {
        return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
      }
      const discarded = await discardUnusedSocialSignIn(service, data.user.id).catch(() => false);
      if (!discarded) {
        logger.error("oauth.unused_sign_in_kept", { authUserId: data.user.id });
      }
      const query = new URLSearchParams({ error: "social_signup_closed" });
      if (searchParams.get("next")) query.set("next", next);
      return NextResponse.redirect(`${origin}/login?${query.toString()}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
