import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { safeNextPath } from "@/lib/services/auth-emails";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ensureOAuthUserProfile } from "@/lib/services/oauth-profile";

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
      try {
        const service = await createSupabaseServiceClient();
        const profile = await ensureOAuthUserProfile(service, data.user);
        if (profile.deleted) {
          await supabase.auth.signOut();
          return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
        }
      } catch {
        return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
      }
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
