/**
 * "Email me a sign-in code": find the account, make a one-time token, and
 * mail the code and the link through our own email provider.
 *
 * Supabase would create an account for an unknown address if asked for a
 * magic link, so the account is always looked up first and the token is made
 * for the address already on that account. Nothing here can create one.
 */

import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { escapeLikePattern } from "@/lib/utils/registration";
import { isUsableAccountStatus } from "@/lib/utils/api-auth";
import { mayUseEmailSignIn } from "@/lib/auth/sign-in-settings";
import {
  buildAuthConfirmUrl,
  buildSignInUrl,
  hasRealInbox,
  sendSignInEmail,
  sendVerificationEmail,
} from "@/lib/services/auth-emails";

/**
 * What happened, for the log. The person who asked is told the same thing in
 * every case, so the answer never shows whether an address has an account.
 */
export type EmailSignInOutcome =
  /** A sign-in code and link went out. */
  | "sent"
  /** The address was never confirmed, so the confirmation email went out instead. */
  | "sent_confirmation"
  | "no_account"
  /** A child's account signs in with its password only. */
  | "child"
  /** Suspended, banned, inactive, or waiting for a parent's consent. */
  | "blocked"
  /** A made-up address nobody reads. */
  | "no_inbox"
  | "link_failed"
  /** The account changed hands between the lookup and the token. Nothing is sent. */
  | "account_changed"
  | "email_failed";

export interface EmailSignInRequest {
  /** Trimmed and lowercased. */
  email: string;
  siteUrl: string;
  /** Where to land after signing in. Already checked as a same-site path. */
  next: string;
  /** Asked for from the phone app. */
  fromApp: boolean;
}

export async function sendEmailSignIn(request: EmailSignInRequest): Promise<EmailSignInOutcome> {
  const supabase = await createSupabaseServiceClient();

  const { data: profile } = await supabase
    .from("users")
    .select("auth_id, role, status, display_name")
    // Case-insensitive: rows created before emails were normalized may hold
    // the address exactly as it was typed.
    .ilike("email", escapeLikePattern(request.email))
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!profile?.auth_id) return "no_account";
  if (!mayUseEmailSignIn(profile.role)) return "child";
  if (!isUsableAccountStatus(profile.status)) return "blocked";

  const { data: found } = await supabase.auth.admin.getUserById(profile.auth_id);
  const authUser = found?.user;
  const address = authUser?.email;
  if (!authUser || !address) return "no_account";
  if (!hasRealInbox(address)) return "no_inbox";
  const confirmed = Boolean(authUser.email_confirmed_at);

  const { data, error } = await supabase.auth.admin.generateLink({ type: "magiclink", email: address });
  if (error || !data?.properties?.hashed_token) return "link_failed";
  // The token must belong to the account we looked up. If that account was
  // removed in the last moment, Supabase answers with a different one.
  if (data.user?.id !== profile.auth_id) return "account_changed";

  if (!confirmed) {
    // Using the token confirms the address. Say so, in the email the person
    // would have got from "resend my confirmation".
    const result = await sendVerificationEmail({
      to: address,
      displayName: profile.display_name ?? null,
      confirmUrl: buildAuthConfirmUrl(
        request.siteUrl,
        data.properties.hashed_token,
        "magiclink",
        request.next,
        profile.auth_id,
        request.fromApp
      ),
      code: data.properties.email_otp,
    });
    return result.success ? "sent_confirmation" : "email_failed";
  }

  const result = await sendSignInEmail({
    to: address,
    signInUrl: buildSignInUrl(request.siteUrl, data.properties.hashed_token, request.next, profile.auth_id, request.fromApp),
    code: data.properties.email_otp,
  });
  return result.success ? "sent" : "email_failed";
}
