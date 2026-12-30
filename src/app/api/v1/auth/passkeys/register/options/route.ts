import { NextRequest } from "next/server";
import { generateRegistrationOptions, type AuthenticatorTransport } from "@simplewebauthn/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { getWebAuthnConfig } from "@/lib/auth/webauthn";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    if (user.role === "child") {
      throw new ApiError(403, "Passkeys are not available for child accounts.");
    }

    const supabase = await createSupabaseServiceClient();
    const [{ data: existing }, { data: profile }] = await Promise.all([
      supabase
        .from("user_passkeys")
        .select("credential_id, transports")
        .eq("user_id", user.id)
        .limit(20),
      supabase.from("users").select("email").eq("id", user.id).maybeSingle(),
    ]);

    const userEmail = (profile?.email as string | undefined) || user.id;
    const { rpID, rpName } = getWebAuthnConfig(request);
    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: userEmail,
      userDisplayName: user.display_name || userEmail,
      attestationType: "none",
      excludeCredentials: (existing || []).map((c) => ({
        id: c.credential_id as string,
        transports: ((c.transports as string[] | null) ?? []) as AuthenticatorTransport[],
      })),
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "preferred",
      },
    });

    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
    const { error } = await supabase.from("webauthn_challenges").insert({
      challenge: options.challenge,
      user_id: user.id,
      purpose: "register",
      expires_at: expiresAt,
    });

    if (error) throw new ApiError(500, "Couldn't start passkey registration.");
    return Response.json({ options });
  } catch (error) {
    return errorResponse(error);
  }
}
