import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { resolveSocialSignIn } from "@/lib/services/oauth-profile";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils/safe-next-path";
import FinishSignupForm from "./finish-signup-form";

export const metadata: Metadata = { title: "Finish setting up your account" };

type Param = string | string[] | undefined;

function first(value: Param): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Same-origin paths only, and never back to a sign-in or sign-up page. */
function resolveNext(raw: string | undefined): string {
  const next = safeNextPath(raw, "/dashboard");
  return /^\/(login|register|finish-signup)(\/|\?|$)/.test(next) ? "/dashboard" : next;
}

/** The name the provider gave, as a starting point. The person can edit it. */
function providerName(meta: Record<string, unknown> | undefined): string {
  const name = meta?.full_name ?? meta?.name;
  return typeof name === "string" ? name.trim() : "";
}

export default async function FinishSignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: Param; ref?: Param }>;
}) {
  const params = await searchParams;
  const next = resolveNext(first(params.next));
  const loginHref = `/login?next=${encodeURIComponent(next)}`;

  const { data } = await (await createSupabaseServerClient()).auth.getUser();
  if (!data.user) redirect(loginHref);

  const signIn = await resolveSocialSignIn(await createSupabaseServiceClient(), data.user);
  if (signIn.status === "ready") redirect(next);
  // /login explains a session that has no account.
  if (signIn.status !== "new" && signIn.status !== "incomplete") redirect(loginHref);

  return (
    <FinishSignupForm
      next={next}
      email={data.user.email ?? ""}
      referralCode={first(params.ref)?.trim().toUpperCase() ?? ""}
      existingAccount={signIn.status === "incomplete"}
      displayName={signIn.status === "incomplete" ? signIn.profile.display_name ?? "" : ""}
      fullName={providerName(data.user.user_metadata)}
    />
  );
}
